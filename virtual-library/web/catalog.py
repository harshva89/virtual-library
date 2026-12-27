"""Catalog + shelf layout. Reads data/library.db (read-only) and decides where every book lives.

Independent of the 3D map: a map only has to provide CABINETS_PER_HALL slots,
each SHELVES shelves of SHELF_WIDTH metres.
"""
import json
import re
import sqlite3
import time
import unicodedata
import zlib
from collections import defaultdict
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
KINDS = ("front", "spine", "back")
ASSET_ID = re.compile(r"(?:OL|MOCK)\w+")
SEARCH_TIME_LIMIT = 1.0         # seconds allowed for the whole-catalog (unshelved) lookup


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


def fold(text):
    """Lower-case, accent-free text for matching."""
    text = unicodedata.normalize("NFKD", text.casefold())
    return "".join(c for c in text if not unicodedata.combining(c))


def words_of(text):
    return re.findall(r"[^\W_]+", fold(text))


def searchable(text):
    """' word word word' so that ' ' + prefix is a cheap word-prefix test."""
    words = words_of(text)
    if "'" in text or "\u2019" in text:          # let "enders" find "Ender's"
        words += words_of(text.replace("'", "").replace("\u2019", ""))
    return " " + " ".join(words)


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

    def asset_path(self, olid, kind):
        """A book's own JPG, else the shared _sample one (mock setup), else None."""
        if not ASSET_ID.fullmatch(olid) or kind not in KINDS:
            return None
        for folder in (olid, "_sample"):
            path = self.covers_dir / folder / f"{kind}.jpg"
            if path.is_file():
                return path
        return None

    def _read_folder(self, folder):
        """(available kinds, meta.json contents) for one cover folder, in one directory listing."""
        try:
            names = {p.name for p in folder.iterdir()}
        except OSError:
            return [], {}
        meta = {}
        if "meta.json" in names:
            try:
                meta = json.loads((folder / "meta.json").read_text(encoding="utf-8"))
            except (OSError, ValueError):
                pass
        return [kind for kind in KINDS if f"{kind}.jpg" in names], meta

    def _asset_info(self, olid, folders, sample):
        assets, meta = self._read_folder(self.covers_dir / olid) if olid in folders else ([], {})
        assets, meta = assets or sample[0], meta or sample[1]
        return assets, meta.get("bg"), meta.get("title_colour")

    def _record(self, work, names, subjects, editions, asset_info, genre_override=None):
        key = work["work_key"]
        pages = sorted(r["page_count"] for r in editions if r["page_count"] and 20 <= r["page_count"] <= 3000)
        median_pages = pages[len(pages) // 2] if pages else None
        edition_cover = next((r["cover_id"] for r in editions if r["cover_id"] and r["cover_id"] > 0), None)
        cover = work["cover_id"] if work["cover_id"] and work["cover_id"] > 0 else edition_cover
        ranked = sorted(editions, key=lambda r: (r["isbn13"] is None, r["publish_date"] is None))
        best = next((r for r in ranked if r["isbn13"] or r["isbn10"]), editions[0] if editions else None)
        assets, color, ink = asset_info
        return {
            "key": key, "title": work["title"], "author": names[0] if names else "Unknown author",
            "authors": names or ["Unknown author"], "genre": genre_override or genre_for(subjects),
            "pages": median_pages, "cover": cover, "cover_url": work["front_cover_url"],
            "t": thickness_for(median_pages), "h": height_for(key), "subjects": subjects[:12],
            "all_subjects": subjects,
            "description": work["description"], "year": work["first_publish_year"],
            "edition": {k: best[k] for k in best.keys() if k != "work_key"} if best else {},
            "assets": assets, "color": color, "ink": ink,
        }

    WORK_COLUMNS = "w.work_key, w.title, w.cover_id, w.front_cover_url, w.description, w.first_publish_year"
    EDITION_COLUMNS = ("e.work_key, e.page_count, e.cover_id, e.isbn13, e.isbn10, e.publisher, "
                       "e.publish_date, e.physical_format")

    def _load(self):
        """Read every shelved book with four bulk queries instead of four queries per book."""
        con = self.connect()
        try:
            con.execute("ATTACH DATABASE ? AS app", (str(self.app_db),))
            con.execute("CREATE TEMP TABLE shelf AS SELECT work_key, genre FROM app.library_books ORDER BY rowid")
            join = "FROM temp.shelf s CROSS JOIN"      # CROSS JOIN: drive from the short list
            names, subjects, editions = defaultdict(list), defaultdict(list), defaultdict(list)
            for key, name in con.execute(
                    f"SELECT s.work_key, a.name {join} work_authors wa ON wa.work_key=s.work_key "
                    "LEFT JOIN authors a ON a.author_key=wa.author_key ORDER BY s.rowid, wa.rowid"):
                if name:
                    names[key].append(name)
            for key, subject in con.execute(
                    f"SELECT s.work_key, ws.subject {join} work_subjects ws ON ws.work_key=s.work_key "
                    "ORDER BY s.rowid, ws.rowid"):
                subjects[key].append(subject)
            for row in con.execute(f"SELECT {self.EDITION_COLUMNS} {join} editions e ON e.work_key=s.work_key"):
                editions[row["work_key"]].append(row)
            works = con.execute(f"SELECT {self.WORK_COLUMNS}, s.genre AS genre {join} works w "
                                "ON w.work_key=s.work_key ORDER BY s.rowid").fetchall()
        finally:
            con.close()

        try:
            folders = {p.name for p in self.covers_dir.iterdir() if p.is_dir()}
        except OSError:
            folders = set()
        sample = self._read_folder(self.covers_dir / "_sample")
        olids = [w["work_key"].rsplit("/", 1)[-1] for w in works]
        infos = [self._asset_info(olid, folders, sample) for olid in olids]

        books = []
        for rank, (work, info) in enumerate(zip(works, infos)):
            key = work["work_key"]
            b = self._record(work, names[key], subjects[key], editions[key], info, work["genre"])
            b["rank"] = rank                             # library_books order = popularity
            title, authors = searchable(b["title"]), searchable(" ".join(names[key]))
            other = searchable(" ".join([b["genre"], *subjects[key]]))
            b["search"] = (title, authors, other, title + authors + other)
            books.append(b)

        order = [g for g, _ in GENRE_RULES] + [FALLBACK_GENRE]
        books.sort(key=lambda b: (order.index(b["genre"]), sort_name(b["author"]), b["title"].casefold()))
        self.books = books
        self.by_key = {b["key"]: b for b in books}
        self.by_rank = sorted(books, key=lambda b: b["rank"])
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
            previous = cab["books"][-1] if cab["books"] else None
            b["position"] = previous["position"] + 1 if previous and previous["shelf"] == shelf else 1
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
        """Where a book is. Each map turns this into its own walking directions."""
        return {"hall": b["cabinet"] // CABINETS_PER_HALL, "cabinet": b["cabinet"],
                "slot": b["cabinet"] % CABINETS_PER_HALL, "shelf": b["shelf"], "position": b["position"]}

    def _search_shelves(self, words, limit):
        """All words must appear somewhere in the book; title matches rank first."""
        needles = [" " + w for w in words]
        phrase = " " + " ".join(words)
        hits = []
        for b in self.by_rank:
            title, authors, other, combined = b["search"]
            if not all(n in combined for n in needles):
                continue
            if title.startswith(phrase):
                score = 0
            elif all(n in title for n in needles):
                score = 1
            elif all(n in authors for n in needles):
                score = 2
            elif all(n in title or n in authors for n in needles):
                score = 3
            else:
                score = 4
            hits.append((score, b["rank"], b))
        hits.sort(key=lambda h: h[:2])
        return [h[2] for h in hits]

    def _search_stacks(self, words, limit):
        """Unshelved books from the FTS index. Rows come back in rowid (popularity) order, so LIMIT stops early."""
        match = " ".join(f'"{w}"*' if len(w) > 1 else f'"{w}"' for w in words)
        con = sqlite3.connect(f"{self.app_db.as_uri()}?mode=ro", uri=True)
        deadline = time.monotonic() + SEARCH_TIME_LIMIT
        con.set_progress_handler(lambda: time.monotonic() > deadline, 1000)
        rows = []
        try:
            for row in con.execute("SELECT work_key, title, authors, genre FROM search "
                                   "WHERE search MATCH ? LIMIT ?", (match, limit * 4)):
                rows.append(row)
        except sqlite3.OperationalError as exc:
            if "interrupted" not in str(exc):
                raise
        finally:
            con.close()
        return rows

    def search(self, query, limit=40):
        words = words_of(query)
        if sum(map(len, words)) < 2:
            return []
        results, seen = [], set()

        def add(key, title, author, genre, location):
            identity = (" ".join(words_of(title)), fold(author))
            if identity not in seen and len(results) < limit:
                seen.add(identity)
                results.append({"key": key, "title": title, "author": author, "genre": genre, "location": location})

        for b in self._search_shelves(words, limit):
            add(b["key"], b["title"], b["author"], b["genre"], self.location(b))
            if len(results) >= limit:
                return results
        for key, title, authors, genre in self._search_stacks(words, limit):
            if key not in self.by_key:
                add(key, title, (authors or "").split(", ")[0] or "Unknown author", genre, None)
        return results

    def detail(self, key):
        con = self.connect()
        try:
            work = con.execute(f"SELECT {self.WORK_COLUMNS} FROM works w WHERE w.work_key=?", (key,)).fetchone()
            if not work:
                return None
            names = [r[0] for r in con.execute(
                "SELECT a.name FROM work_authors wa LEFT JOIN authors a USING(author_key) "
                "WHERE wa.work_key=? ORDER BY wa.rowid", (key,)) if r[0]]
            subjects = [r[0] for r in con.execute(
                "SELECT subject FROM work_subjects WHERE work_key=? ORDER BY rowid", (key,))]
            editions = con.execute(
                f"SELECT {self.EDITION_COLUMNS} FROM editions e WHERE e.work_key=?", (key,)).fetchall()
            rating = con.execute("SELECT average_rating, ratings_count FROM ratings WHERE work_key=?", (key,)).fetchone()
        finally:
            con.close()
        shelved = self.by_key.get(key)
        folder = self.covers_dir / key.rsplit("/", 1)[-1]
        info = ((shelved["assets"], shelved["color"], shelved["ink"]) if shelved else
                self._asset_info(folder.name, {folder.name} if ASSET_ID.fullmatch(folder.name) else set(),
                                 self._read_folder(self.covers_dir / "_sample")))
        b = self._record(work, names, subjects, editions, info, shelved["genre"] if shelved else None)
        return {
            "key": key, "title": b["title"], "authors": b["authors"], "genre": b["genre"],
            "pages": b["pages"], "cover": b["cover"], "coverUrl": b["cover_url"],
            "t": b["t"], "h": b["h"], "subjects": b["subjects"],
            "description": b["description"], "year": b["year"], "edition": b["edition"],
            "rating": dict(rating) if rating else None,
            "assets": b["assets"], "color": b["color"], "ink": b["ink"],
            "location": self.location(shelved) if shelved else None,
        }
