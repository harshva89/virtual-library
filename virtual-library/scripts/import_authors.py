#!/usr/bin/env python3
"""Import display names for author keys already linked to works in SQLite."""

from __future__ import annotations

import argparse
import gzip
import json
import sqlite3
import sys
import time
from pathlib import Path


def open_text(path: Path):
    return gzip.open(path, "rt", encoding="utf-8", errors="replace") if path.suffix == ".gz" else path.open("r", encoding="utf-8", errors="replace")


def parse_line(line: str):
    parts = line.rstrip("\n").split("\t")
    if len(parts) < 5 or parts[0] != "/type/author":
        return None
    try:
        record = json.loads(parts[4])
    except json.JSONDecodeError:
        return None
    return parts[1], record.get("name")


def main() -> None:
    parser = argparse.ArgumentParser(description="Import names from an Open Library authors dump")
    parser.add_argument("--authors-dump", type=Path, required=True)
    parser.add_argument("--database", type=Path, default=Path("data/library.db"))
    parser.add_argument("--progress-every", type=int, default=500_000)
    args = parser.parse_args()

    connection = sqlite3.connect(args.database)
    connection.execute("CREATE TABLE IF NOT EXISTS authors (author_key TEXT PRIMARY KEY, name TEXT)")
    needed = {row[0] for row in connection.execute("SELECT DISTINCT author_key FROM work_authors")}
    print(f"Author keys needed by catalog: {len(needed):,}", flush=True)

    scanned = matched = inserted = 0
    started = time.monotonic()
    batch = []
    with open_text(args.authors_dump) as source:
        for line in source:
            scanned += 1
            parsed = parse_line(line)
            if parsed:
                key, name = parsed
                if key in needed and isinstance(name, str) and name.strip():
                    batch.append((key, name.strip()))
                    matched += 1
            if len(batch) >= 5000:
                connection.executemany("INSERT OR REPLACE INTO authors(author_key, name) VALUES (?, ?)", batch)
                connection.commit(); inserted += len(batch); batch.clear()
            if scanned % args.progress_every == 0:
                rate = scanned / max(time.monotonic() - started, 0.1)
                print(f"Scanned {scanned:,} author records ({rate:,.0f}/sec), imported {inserted + len(batch):,}", flush=True)
    if batch:
        connection.executemany("INSERT OR REPLACE INTO authors(author_key, name) VALUES (?, ?)", batch)
        connection.commit(); inserted += len(batch)
    total = connection.execute("SELECT COUNT(*) FROM authors").fetchone()[0]
    print(json.dumps({"scanned": scanned, "matched": matched, "inserted": inserted, "authors_in_db": total}))
    connection.close()


if __name__ == "__main__":
    main()
