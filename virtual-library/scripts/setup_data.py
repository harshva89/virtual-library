"""Download ranking dumps, rebuild app.db, or create a repeat-book benchmark DB.

Examples:
    python scripts/setup_data.py --mode full
    python scripts/setup_data.py --mode mock --mock-count 12000

The full mode never modifies data/library.db. It overwrites the two ranking
dumps and replaces data/app.db after the build succeeds. Mock mode creates two
separate databases and leaves all source data untouched.
"""
from __future__ import annotations

import argparse
import shutil
import sqlite3
import subprocess
import sys
import urllib.request
from pathlib import Path


PROJECT = Path(__file__).resolve().parent.parent
MOCK_COVERS = PROJECT / "data" / "mock-covers"
DUMP_URLS = {
    "ratings": "https://openlibrary.org/data/ol_dump_ratings_latest.txt.gz",
    "reading-log": "https://openlibrary.org/data/ol_dump_reading-log_latest.txt.gz",
}


def download(url: str, destination: Path) -> None:
    destination.parent.mkdir(parents=True, exist_ok=True)
    temporary = destination.with_name(destination.name + ".download")
    temporary.unlink(missing_ok=True)
    request = urllib.request.Request(url, headers={"User-Agent": "VirtualLibrary/1.0"})
    print(f"Downloading {url}")
    with urllib.request.urlopen(request, timeout=60) as response, temporary.open("wb") as output:
        shutil.copyfileobj(response, output)
    temporary.replace(destination)
    print(f"Wrote {destination} ({destination.stat().st_size / 1024 / 1024:.1f} MB)")


def one_source_book(connection: sqlite3.Connection, key: str):
    work = connection.execute(
        "SELECT title, description, first_publish_year, cover_id, front_cover_url, "
        "classification_score, classification_reason FROM works WHERE work_key=?", (key,)
    ).fetchone()
    if not work:
        raise SystemExit(f"Mock source work not found: {key}")
    authors = connection.execute(
        "SELECT a.name FROM work_authors wa JOIN authors a USING(author_key) "
        "WHERE wa.work_key=? ORDER BY wa.rowid", (key,)
    ).fetchall()
    subjects = connection.execute(
        "SELECT subject FROM work_subjects WHERE work_key=? ORDER BY rowid", (key,)
    ).fetchall()
    editions = connection.execute(
        "SELECT isbn10, isbn13, publisher, publish_date, language, page_count, physical_format, cover_id "
        "FROM editions WHERE work_key=?", (key,)
    ).fetchall()
    return work, [row[0] for row in authors if row[0]], [row[0] for row in subjects], editions


def create_mock(source_path: Path, mock_database: Path, mock_app: Path, source_key: str, count: int) -> None:
    source = sqlite3.connect(f"{source_path.resolve().as_uri()}?mode=ro", uri=True)
    try:
        work, author_names, subjects, editions = one_source_book(source, source_key)
    finally:
        source.close()
    if not author_names:
        author_names = ["Mock author"]
    if not editions:
        editions = [(None, None, None, None, "eng", 300, "Paperback", work[3])]

    mock_database.parent.mkdir(parents=True, exist_ok=True)
    mock_app.parent.mkdir(parents=True, exist_ok=True)
    mock_database.unlink(missing_ok=True)
    mock_app.unlink(missing_ok=True)

    db = sqlite3.connect(mock_database)
    db.executescript(
        """
        CREATE TABLE works (
            work_key TEXT PRIMARY KEY, title TEXT NOT NULL, description TEXT,
            first_publish_year INTEGER, cover_id INTEGER, front_cover_url TEXT,
            classification_score INTEGER NOT NULL, classification_reason TEXT NOT NULL
        );
        CREATE TABLE editions (
            edition_key TEXT PRIMARY KEY, work_key TEXT NOT NULL, isbn10 TEXT, isbn13 TEXT,
            publisher TEXT, publish_date TEXT, language TEXT NOT NULL, page_count INTEGER,
            physical_format TEXT, cover_id INTEGER, FOREIGN KEY(work_key) REFERENCES works(work_key)
        );
        CREATE TABLE authors (author_key TEXT PRIMARY KEY, name TEXT);
        CREATE TABLE work_authors (work_key TEXT NOT NULL, author_key TEXT NOT NULL,
                                   PRIMARY KEY(work_key, author_key));
        CREATE TABLE work_subjects (work_key TEXT NOT NULL, subject TEXT NOT NULL,
                                    PRIMARY KEY(work_key, subject));
        CREATE TABLE ratings (work_key TEXT PRIMARY KEY, average_rating REAL, ratings_count INTEGER);
        """
    )
    db.execute("INSERT INTO authors VALUES (?, ?)", ("/authors/MOCK", author_names[0]))
    for number in range(count):
        key = f"/works/MOCK{number:06d}W"
        db.execute(
            "INSERT INTO works VALUES (?,?,?,?,?,?,?,?)",
            (key, work[0], work[1], work[2], work[3], work[4], work[5] or 0, work[6] or "mock"),
        )
        db.execute("INSERT INTO work_authors VALUES (?,?)", (key, "/authors/MOCK"))
        db.executemany("INSERT INTO work_subjects VALUES (?,?)", ((key, subject) for subject in subjects))
        for edition_number, edition in enumerate(editions):
            db.execute(
                "INSERT INTO editions VALUES (?,?,?,?,?,?,?,?,?,?)",
                (f"/editions/MOCK{number:06d}-{edition_number}", key, *edition),
            )
    db.execute("CREATE INDEX editions_work_key ON editions(work_key)")
    db.commit()
    db.close()

    app = sqlite3.connect(mock_app)
    app.execute("CREATE TABLE library_books(work_key TEXT PRIMARY KEY, genre TEXT, score REAL)")
    app.execute("CREATE VIRTUAL TABLE search USING fts5(work_key UNINDEXED, title, authors, genre, subjects, "
                "tokenize='unicode61 remove_diacritics 2', prefix='2 3 4')")
    sys.path.insert(0, str(PROJECT / "web"))
    from catalog import genre_for
    genre = genre_for(subjects)
    rows = [(f"/works/MOCK{number:06d}W", genre, 1.0) for number in range(count)]
    app.executemany("INSERT INTO library_books VALUES (?,?,?)", rows)
    app.executemany(
        "INSERT INTO search VALUES (?,?,?,?,?)",
        ((key, work[0], author_names[0], genre, " ; ".join(subjects)) for key, _, _ in rows),
    )
    app.execute("INSERT INTO search(search) VALUES('optimize')")
    app.commit()
    app.close()
    sample = MOCK_COVERS / "_sample"
    if not all((sample / f"{kind}.jpg").is_file() for kind in ("front", "spine", "back")):
        raise SystemExit(f"Mock sample covers are incomplete: {sample}")
    print(f"Created mock source: {mock_database}")
    print(f"Created mock app DB: {mock_app}")
    print(f"Using shared mock covers: {sample}")
    print(f"Inserted {count:,} copies of {work[0]!r} with unique synthetic work keys.")


def build_full(args, ratings_dump: Path, reading_log_dump: Path) -> None:
    if not Path(args.database).exists():
        raise SystemExit(f"Source database not found: {args.database}. Build library.db first.")
    command = [sys.executable, str(PROJECT / "scripts" / "build_app_db.py"),
               "--database", args.database, "--app-db", args.app_db,
               "--ratings-dump", str(ratings_dump), "--reading-log-dump", str(reading_log_dump)]
    if args.include:
        command += ["--include", args.include]
    if args.exclude:
        command += ["--exclude", args.exclude]
    subprocess.run(command, check=True, cwd=PROJECT)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--mode", choices=("full", "mock"), required=True)
    parser.add_argument("--database", default="data/library.db")
    parser.add_argument("--app-db", default="data/app.db")
    parser.add_argument("--dump-dir", default="data/dumps")
    parser.add_argument("--include", default="data/shelf_include.txt")
    parser.add_argument("--exclude", default="data/shelf_exclude.txt")
    parser.add_argument("--mock-database", default="data/mock_library.db")
    parser.add_argument("--mock-app-db", default="data/mock_app.db")
    parser.add_argument("--mock-key", default="/works/OL74504W")
    parser.add_argument("--mock-count", type=int, default=12000)
    args = parser.parse_args()

    if args.mode == "mock":
        create_mock(Path(args.database), Path(args.mock_database), Path(args.mock_app_db), args.mock_key, args.mock_count)
        return

    dump_dir = Path(args.dump_dir)
    ratings_dump = dump_dir / "ol_dump_ratings_latest.txt.gz"
    reading_log_dump = dump_dir / "ol_dump_reading-log_latest.txt.gz"
    download(DUMP_URLS["ratings"], ratings_dump)
    download(DUMP_URLS["reading-log"], reading_log_dump)
    build_full(args, ratings_dump, reading_log_dump)


if __name__ == "__main__":
    main()
