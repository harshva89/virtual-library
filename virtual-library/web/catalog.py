"""Catalog + shelf layout. Reads data/library.db (read-only) and decides where every book lives.

Independent of the 3D map: a map only has to provide CABINETS_PER_HALL slots,
each SHELVES shelves of SHELF_WIDTH metres.
"""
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
    def __init__(self, db_path):
        self.db_path = Path(db_path).resolve()
        if not self.db_path.exists():
            raise FileNotFoundError(f"Database not found: {self.db_path}")
        self._load()

    def connect(self):
        con = sqlite3.connect(f"{self.db_path.as_uri()}?mode=ro", uri=True, timeout=10)
        con.row_factory = sqlite3.Row
        return con

    def _load(self):
        con = self.connect()
        try:
            # ORDER BY rowid keeps the insertion order, so "first genre/author" means what you expect.
            subjects = {}
            for r in con.execute("SELECT work_key, subject FROM work_subjects ORDER BY rowid"):
                subjects.setdefault(r[0], []).append(r[1])
            authors = {}
            for r in con.execute(
                "SELECT wa.work_key, a.name FROM work_authors wa "
                "LEFT JOIN authors a ON a.author_key = wa.author_key ORDER BY wa.rowid"
            ):
                if r[1]:
                    authors.setdefault(r[0], []).append(r[1])
            editions = {}
            for r in con.execute("SELECT work_key, page_count, cover_id FROM editions"):
                e = editions.setdefault(r[0], [[], None])
                if r[1] and 20 <= r[1] <= 3000:
                    e[0].append(r[1])
                if e[1] is None and r[2] and r[2] > 0:
                    e[1] = r[2]

            books = []
            for r in con.execute("SELECT work_key, title, cover_id, front_cover_url FROM works"):
                key = r["work_key"]
                pages, ed_cover = editions.get(key, ([], None))
                pages = sorted(pages)[len(pages) // 2] if pages else None
                names = authors.get(key) or ["Unknown author"]
                cover = r["cover_id"] if r["cover_id"] and r["cover_id"] > 0 else ed_cover
                books.append({
                    "key": key, "title": r["title"], "author": names[0], "authors": names,
                    "genre": genre_for(subjects.get(key, [])), "pages": pages,
                    "cover": cover, "cover_url": r["front_cover_url"],
                    "t": thickness_for(pages), "h": height_for(key),
                })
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
        fields = ("key", "title", "author", "shelf", "x", "t", "h")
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
        words = query.casefold().split()
        if not words:
            return []
        con = self.connect()
        try:
            like = "%" + " ".join(words).replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_") + "%"
            by_subject = {r[0] for r in con.execute(
                "SELECT work_key FROM work_subjects WHERE subject LIKE ? ESCAPE '\\'", (like,))}
        finally:
            con.close()
        hits = []
        for b in self.books:
            title = b["title"].casefold()
            hay = f"{title} {' '.join(b['authors'])} {b['genre']}".casefold()
            in_text = all(w in hay for w in words)
            if in_text or b["key"] in by_subject:
                rank = 0 if title.startswith(words[0]) else 1 if in_text else 2
                hits.append((rank, title, b))
        hits.sort(key=lambda h: h[:2])
        return [{"key": b["key"], "title": b["title"], "author": b["author"], "genre": b["genre"],
                 "location": self.location(b)} for _, _, b in hits[:limit]]

    def detail(self, key):
        b = self.by_key.get(key)
        if not b:
            return None
        con = self.connect()
        try:
            w = con.execute("SELECT description, first_publish_year FROM works WHERE work_key=?", (key,)).fetchone()
            ed = con.execute(
                "SELECT isbn13, isbn10, publisher, publish_date, physical_format FROM editions "
                "WHERE work_key=? ORDER BY (isbn13 IS NULL), (publisher IS NULL) LIMIT 1", (key,)).fetchone()
            rating = con.execute("SELECT average_rating, ratings_count FROM ratings WHERE work_key=?", (key,)).fetchone()
            subs = [r[0] for r in con.execute(
                "SELECT subject FROM work_subjects WHERE work_key=? ORDER BY rowid LIMIT 12", (key,))]
        finally:
            con.close()
        return {
            "key": key, "title": b["title"], "authors": b["authors"], "genre": b["genre"],
            "pages": b["pages"], "cover": b["cover"], "coverUrl": b["cover_url"],
            "t": b["t"], "h": b["h"], "subjects": subs,
            "description": w["description"] if w else None,
            "year": w["first_publish_year"] if w else None,
            "edition": dict(ed) if ed else {},
            "rating": dict(rating) if rating else None,
            "location": self.location(b),
        }
