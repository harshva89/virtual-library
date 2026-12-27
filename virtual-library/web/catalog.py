"""Catalog + shelf layout. Reads data/library.db (read-only) and decides where every book lives.

Independent of the 3D map: a map only has to provide CABINETS_PER_HALL slots,
each SHELVES shelves of SHELF_WIDTH metres.
"""
import json
import re
import sqlite3
import zlib
from pathlib import Path

SHELVES = 5
SHELF_WIDTH = 3.2
CABINETS_PER_HALL = 40          # 10 bookcases per side, 2 faces each
BOOK_GAP = 0.003

# Checked in order for EACH subject; the first subject that matches anything wins.
GENRE_RULES = [
    ("Science Fiction", ("science fiction", "sci-fi", "dystopia", "space opera", "time travel", "cyberpunk")),
    ("Fantasy", ("fantasy", "wizard", "dragons", "magic", "fairy tale")),
    ("Horror", ("horror", "ghost stor", "vampire", "occult", "supernatural")),
    ("Mystery & Crime", ("mystery", "detective", "crime fiction", "murder")),
    ("Thriller", ("thriller", "suspense", "espionage", "spy stor")),
    ("Romance", ("romance", "love stor")),
    ("Historical Fiction", ("historical fiction", "fiction, historical", "historical")),
    ("Western", ("western stor", "westerns", "fiction, western")),
    ("Adventure", ("adventure",)),
    ("Humour & Satire", ("humor", "humour", "satir")),
    ("Young Readers", ("juvenile fiction", "young adult", "children")),
    ("Literary Fiction", ("literary", "classic")),
]
FALLBACK_GENRE = "General Fiction"


def genre_for(subjects):
    for subject in subjects:
        s = subject.lower()
        for genre, needles in GENRE_RULES:
            if any(n in s for n in needles):
                return genre
    return FALLBACK_GENRE


def thickness_for(pages):
    """Spine width in metres. Falls back to a 300-page book."""
    pages = pages if pages and pages > 0 else 300
    return round(min(0.09, max(0.02, 0.008 + pages * 0.00009)), 4)


def height_for(work_key):
    return round(0.27 + (zlib.crc32(work_key.encode()) % 90) / 1000, 3)


def sort_name(name):
    parts = name.replace(",", " ").split()
    while len(parts) > 1 and parts[-1].lower().strip(".") in {"jr", "sr", "ii", "iii", "iv"}:
        parts.pop()
    return (parts[-1].casefold() if parts else "~", name.casefold())


class Catalog:
    def __init__(self, db_path, app_db_path, covers_dir=None):
        self.db_path = Path(db_path).resolve()
        self.app_db = Path(app_db_path).resolve()
        if not self.db_path.exists():
            raise FileNotFoundError(f"Database not found: {self.db_path}")
        if not self.app_db.exists():
            raise FileNotFoundError(f"App database not found: {self.app_db}. Run scripts\\build_app_db.py first.")
        self.covers_dir = Path(covers_dir).resolve() if covers_dir else self.db_path.parent / "covers"
        self._load()

    def connect(self):
        con = sqlite3.connect(f"{self.db_path.as_uri()}?mode=ro", uri=True, timeout=10)
        con.row_factory = sqlite3.Row
        return con

    def _asset_info(self, key):
        olid = key.rsplit("/", 1)[-1]
        if not re.fullmatch(r"(?:OL|MOCK)\w+", olid):
            return [], None, None
        folder = self.covers_dir / olid
        assets = [kind for kind in ("front", "spine", "back") if (folder / f"{kind}.jpg").is_file()]
        if not assets:
            sample = self.covers_dir / "_sample"
            assets = [kind for kind in ("front", "spine", "back") if (sample / f"{kind}.jpg").is_file()]
        meta = {}
        try:
            meta = json.loads((folder / "meta.json").read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError):
            try:
                meta = json.loads((self.covers_dir / "_sample" / "meta.json").read_text(encoding="utf-8"))
            except (OSError, json.JSONDecodeError):
                pass
        return assets, meta.get("bg"), meta.get("title_colour")

    def record(self, con, key, genre_override=None):
        work = con.execute(
            "SELECT work_key, title, cover_id, front_cover_url, description, first_publish_year "
            "FROM works WHERE work_key=?", (key,)).fetchone()
        if not work:
            return None
        names = [r[0] for r in con.execute(
            "SELECT a.name FROM work_authors wa LEFT JOIN authors a USING(author_key) "
            "WHERE wa.work_key=? ORDER BY wa.rowid", (key,)) if r[0]]
        subjects = [r[0] for r in con.execute(
            "SELECT subject FROM work_subjects WHERE work_key=? ORDER BY rowid", (key,))]
        editions = con.execute(
            "SELECT page_count, cover_id, isbn13, isbn10, publisher, publish_date, physical_format "
            "FROM editions WHERE work_key=?", (key,)).fetchall()
        pages = sorted(r[0] for r in editions if r[0] and 20 <= r[0] <= 3000)
        median_pages = pages[len(pages) // 2] if pages else None
        edition_cover = next((r[1] for r in editions if r[1] and r[1] > 0), None)
        cover = work["cover_id"] if work["cover_id"] and work["cover_id"] > 0 else edition_cover
        best = next((r for r in sorted(editions, key=lambda r: (r[2] is None, r[5] is None)) if r[2] or r[3]),
                    editions[0] if editions else None)
        assets, color, ink = self._asset_info(key)
        return {
            "key": key, "title": work["title"], "author": names[0] if names else "Unknown author",
            "authors": names or ["Unknown author"], "genre": genre_override or genre_for(subjects),
            "pages": median_pages, "cover": cover, "cover_url": work["front_cover_url"],
            "t": thickness_for(median_pages), "h": height_for(key), "subjects": subjects[:12],
            "description": work["description"], "year": work["first_publish_year"],
            "edition": dict(best) if best else {}, "assets": assets, "color": color, "ink": ink,
        }

    def _load(self):
        con = self.connect()
        try:
            con.execute("ATTACH DATABASE ? AS app", (str(self.app_db),))
            books = [self.record(con, row[0], row[1])
                     for row in con.execute("SELECT work_key, genre FROM app.library_books ORDER BY rowid")]
            books = [book for book in books if book]
        finally:
            con.close()

        order = [g for g, _ in GENRE_RULES] + [FALLBACK_GENRE]
        books.sort(key=lambda b: (order.index(b["genre"]), sort_name(b["author"]), b["title"].casefold()))
        self.books = books
        self.by_key = {b["key"]: b for b in books}
        self._pack()

    def _pack(self):
        """Every genre starts a fresh cabinet; fill top shelf first, left to right."""
        self.cabinets = []
        cab = genre = None
        shelf, x = 0, 0.0
        for b in self.books:
            if cab is not None and b["genre"] == genre and x + b["t"] > SHELF_WIDTH:
                shelf, x = shelf + 1, 0.0
            if cab is None or b["genre"] != genre or shelf >= SHELVES:
                genre, shelf, x = b["genre"], 0, 0.0
                cab = {"id": len(self.cabinets), "genre": genre, "books": []}
                self.cabinets.append(cab)
            b["cabinet"], b["shelf"], b["x"] = cab["id"], shelf, round(x, 4)
            cab["books"].append(b)
            x += b["t"] + BOOK_GAP
        for c in self.cabinets:
            first, last = c["books"][0], c["books"][-1]
            c["range"] = f"{sort_name(first['author'])[0].title()} – {sort_name(last['author'])[0].title()}"

    # ---------- API helpers ----------
    @property
    def hall_count(self):
        return max(1, -(-len(self.cabinets) // CABINETS_PER_HALL))

    def overview(self):
        halls = []
        for h in range(self.hall_count):
            cabs = self.cabinets[h * CABINETS_PER_HALL:(h + 1) * CABINETS_PER_HALL]
            halls.append({
                "hall": h,
                "genres": list(dict.fromkeys(c["genre"] for c in cabs)),
                "cabinets": [
                    {"id": c["id"], "slot": c["id"] % CABINETS_PER_HALL, "genre": c["genre"],
                     "range": c["range"], "count": len(c["books"])} for c in cabs
                ],
            })
        return {"books": len(self.books), "shelves": SHELVES, "shelfWidth": SHELF_WIDTH,
                "cabinetsPerHall": CABINETS_PER_HALL, "halls": halls}

    def cabinet(self, cab_id):
        fields = ("key", "title", "author", "shelf", "x", "t", "h", "color", "ink", "assets")
        return [{f: b[f] for f in fields} for b in self.cabinets[cab_id]["books"]]

    def location(self, b):
        slot = b["cabinet"] % CABINETS_PER_HALL
        half = CABINETS_PER_HALL // 2
        side = "left" if slot < half else "right"
        case, face = divmod(slot % half, 2)
        hall = b["cabinet"] // CABINETS_PER_HALL
        row = [o for o in self.cabinets[b["cabinet"]]["books"] if o["shelf"] == b["shelf"]]
        position = next(i for i, o in enumerate(row) if o is b) + 1
        face_text = ("the face you see as you walk in" if face == 0
                     else "the far face (walk past it, then turn around)")
        return {
            "hall": hall, "cabinet": b["cabinet"], "slot": slot, "shelf": b["shelf"],
            "directions": (f"Hall {hall + 1}, {side} side, bookcase {case + 1} from the entrance, "
                           f"{face_text}. Shelf {b['shelf'] + 1} from the top, book {position} from the left."),
        }

    def search(self, query, limit=40):
        words = re.findall(r"\w+", query)
        if sum(map(len, words)) < 2:
            return []
        match = " ".join(f'"{word}"*' for word in words)
        con = sqlite3.connect(f"{self.app_db.as_uri()}?mode=ro", uri=True)
        try:
            sql = "SELECT work_key, title, authors, genre, subjects FROM search WHERE search MATCH ? {} ORDER BY rowid LIMIT ?"
            fetch_limit = limit * 4
            shelved = con.execute(sql.format("AND work_key IN (SELECT work_key FROM library_books)"),
                                  (match, fetch_limit)).fetchall()
            everything = con.execute(sql.format(""), (match, fetch_limit)).fetchall()
        finally:
            con.close()
        def token_prefix(value, word):
            return re.search(rf"(?<!\w){re.escape(word)}\w*", value.casefold()) is not None

        rows, seen_titles = [], set()
        for row in shelved + everything:
            fields = (row[1], row[2], row[3], row[4])
            if not any(all(token_prefix(field or "", word) for word in words) for field in fields):
                continue
            title_key = re.sub(r"\W+", " ", row[1].casefold()).strip()
            if row[0] in {item[0] for item in rows} or title_key in seen_titles:
                continue
            seen_titles.add(title_key)
            rows.append(row)
            if len(rows) >= limit:
                break
        return [{"key": key, "title": title, "author": authors.split(", ")[0] or "Unknown author",
                 "genre": genre, "location": self.location(self.by_key[key]) if key in self.by_key else None}
                for key, title, authors, genre, _subjects in rows]

    def detail(self, key):
        con = self.connect()
        try:
            b = self.record(con, key, self.by_key[key]["genre"] if key in self.by_key else None)
            if not b:
                return None
            rating = con.execute("SELECT average_rating, ratings_count FROM ratings WHERE work_key=?", (key,)).fetchone()
        finally:
            con.close()
        return {
            "key": key, "title": b["title"], "authors": b["authors"], "genre": b["genre"],
            "pages": b["pages"], "cover": b["cover"], "coverUrl": b["cover_url"],
            "t": b["t"], "h": b["h"], "subjects": b["subjects"],
            "description": b["description"], "year": b["year"], "edition": b["edition"],
            "rating": dict(rating) if rating else None,
            "assets": b["assets"], "color": b["color"], "ink": b["ink"],
            "location": self.location(self.by_key[key]) if key in self.by_key else None,
        }
