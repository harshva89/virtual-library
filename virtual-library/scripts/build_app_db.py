"""Build data/app.db: a curated shelf shortlist plus a whole-catalog FTS index."""
import argparse
import gzip
import math
import re
import sqlite3
import sys
import time
from collections import Counter
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "web"))
from catalog import genre_for

QUOTA = {"General Fiction": 2000, "Literary Fiction": 1200, "Mystery & Crime": 1600,
         "Science Fiction": 1100, "Fantasy": 1300, "Romance": 1300, "Thriller": 900,
         "Historical Fiction": 900, "Horror": 500, "Adventure": 400, "Young Readers": 500,
         "Humour & Satire": 200, "Western": 100}
PER_AUTHOR = 15
JUNK = re.compile(r"\b(summary|study guide|sparknotes|cliffs ?notes|box(ed)? set|omnibus|collection set|"
                  r"workbook|journal|notebook|colou?ring book|\d+ books)\b", re.I)


def norm(text):
    return " ".join(re.findall(r"\w+", re.split(r"[:(\[]", text.casefold())[0]))


def dump_counts(path):
    counts, stars = Counter(), Counter()
    if not path:
        return counts, stars
    with gzip.open(path, "rt", encoding="utf-8") as source:
        for line in source:
            parts = line.rstrip("\n").split("\t")
            if not parts or not parts[0]:
                continue
            counts[parts[0]] += 1
            if len(parts) == 4 and parts[2].isdigit():
                stars[parts[0]] += int(parts[2])
    return counts, stars


def read_keys(path):
    if not path or not Path(path).exists():
        return set()
    return {line.strip() for line in Path(path).read_text(encoding="utf-8").splitlines()
            if line.strip() and not line.lstrip().startswith("#")}


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--database", default="data/library.db")
    parser.add_argument("--app-db", default="data/app.db")
    parser.add_argument("--ratings-dump")
    parser.add_argument("--reading-log-dump")
    parser.add_argument("--include", default="data/shelf_include.txt")
    parser.add_argument("--exclude", default="data/shelf_exclude.txt")
    parser.add_argument("--top", type=int, default=30, help="print this many candidates per genre")
    args = parser.parse_args()
    started = time.time()

    src_path = Path(args.database).resolve()
    app_path = Path(args.app_db).resolve()
    source = sqlite3.connect(f"{src_path.as_uri()}?mode=ro", uri=True)
    subjects, authors, editions = {}, {}, {}
    for key, subject in source.execute("SELECT work_key, subject FROM work_subjects ORDER BY rowid"):
        subjects.setdefault(key, []).append(subject)
    for key, name in source.execute(
            "SELECT wa.work_key, a.name FROM work_authors wa JOIN authors a USING(author_key) ORDER BY wa.rowid"):
        if name:
            authors.setdefault(key, []).append(name)
    for key, pages, cover in source.execute("SELECT work_key, page_count, cover_id FROM editions"):
        item = editions.setdefault(key, [0, False, False])
        item[0] += 1
        item[1] |= bool(pages)
        item[2] |= bool(cover and cover > 0)
    ratings, stars = dump_counts(args.ratings_dump)
    read_counts, _ = dump_counts(args.reading_log_dump)

    books = []
    for key, title, description, cover_id in source.execute(
            "SELECT work_key, title, length(coalesce(description,'')) > 80, cover_id FROM works"):
        edition_count, has_pages, edition_cover = editions.get(key, (0, False, False))
        votes = ratings[key]
        quality = (stars[key] + 3.5 * 10) / (votes + 10)
        score = (2.0 * math.log1p(edition_count) + 1.5 * math.log1p(read_counts[key])
                 + 1.5 * math.log1p(votes) + (quality - 3.5) * 2
                 + (1 if description else 0) + (0.5 if has_pages else 0))
        names = authors.get(key, [])
        genre = genre_for(subjects.get(key, []))
        books.append((score, key, title or "Untitled", names, genre,
                      bool((cover_id and cover_id > 0) or edition_cover)))
    source.close()
    books.sort(key=lambda row: (-row[0], row[1]))

    include = read_keys(args.include)
    exclude = read_keys(args.exclude)
    chosen, per_genre, per_author, seen = [], Counter(), Counter(), set()
    forced = [row for row in books if row[1] in include and row[1] not in exclude]
    candidates = forced + [row for row in books if row[1] not in include]
    for score, key, title, names, genre, has_cover in candidates:
        author = names[0] if names else None
        identity = norm(title)
        is_forced = key in include
        if key in exclude or not author or not has_cover or JUNK.search(title):
            continue
        if not is_forced and (per_genre[genre] >= QUOTA.get(genre, 0)
                              or per_author[author] >= PER_AUTHOR):
            continue
        if identity in seen:
            continue
        seen.add(identity)
        per_genre[genre] += 1
        per_author[author] += 1
        chosen.append((key, genre, score))

    app_path.parent.mkdir(parents=True, exist_ok=True)
    tmp = Path(str(app_path) + ".tmp")
    tmp.unlink(missing_ok=True)
    app = sqlite3.connect(tmp)
    app.execute("CREATE TABLE library_books(work_key TEXT PRIMARY KEY, genre TEXT, score REAL)")
    app.executemany("INSERT INTO library_books VALUES(?,?,?)", chosen)
    app.execute("CREATE INDEX library_books_genre ON library_books(genre)")
    app.execute("CREATE VIRTUAL TABLE search USING fts5(work_key UNINDEXED, title, authors, genre, subjects, "
                "tokenize='unicode61 remove_diacritics 2', prefix='2 3 4')")
    app.executemany("INSERT INTO search VALUES(?,?,?,?,?)", (
        (key, title, ", ".join(names), genre, " ; ".join(subjects.get(key, [])[:20]))
        for _, key, title, names, genre, _ in books))
    app.execute("INSERT INTO search(search) VALUES('optimize')")
    app.commit()
    app.close()
    tmp.replace(app_path)

    by_genre = {}
    chosen_keys = {row[0] for row in chosen}
    for _, key, title, names, genre, _ in books:
        if key not in chosen_keys:
            continue
        by_genre.setdefault(genre, []).append((title, names[0] if names else "Unknown author"))
    print(f"{len(chosen):,} shelf books, {len(books):,} searchable, {time.time() - started:.0f}s")
    print(dict(per_genre))
    for genre in sorted(by_genre):
        print(f"\n{genre} (top {args.top})")
        for title, author in by_genre[genre][:args.top]:
            print(f"  {title} — {author}")


if __name__ == "__main__":
    main()


