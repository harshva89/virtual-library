#!/usr/bin/env python3
"""Backfill work-to-author links in an already-built catalog."""

from __future__ import annotations

import argparse
import gzip
import json
import sqlite3
import time
from pathlib import Path


def open_text(path: Path):
    return gzip.open(path, "rt", encoding="utf-8", errors="replace") if path.suffix == ".gz" else path.open("r", encoding="utf-8", errors="replace")


def ref_key(value):
    if isinstance(value, str):
        return value
    if isinstance(value, dict):
        if value.get("key"):
            return str(value["key"])
        for nested in ("author", "work", "edition"):
            key = ref_key(value.get(nested))
            if key:
                return key
    return ""


def main() -> None:
    parser = argparse.ArgumentParser(description="Backfill author links from the works dump")
    parser.add_argument("--works-dump", type=Path, required=True)
    parser.add_argument("--database", type=Path, default=Path("data/library.db"))
    parser.add_argument("--progress-every", type=int, default=500_000)
    args = parser.parse_args()

    connection = sqlite3.connect(args.database)
    works = {row[0] for row in connection.execute("SELECT work_key FROM works")}
    print(f"Catalog works: {len(works):,}", flush=True)
    batch = []
    scanned = links = 0
    started = time.monotonic()
    with open_text(args.works_dump) as source:
        for line in source:
            scanned += 1
            parts = line.rstrip("\n").split("\t")
            if len(parts) < 5 or parts[0] != "/type/work" or parts[1] not in works:
                continue
            try:
                record = json.loads(parts[4])
            except json.JSONDecodeError:
                continue
            for item in record.get("authors", []) or []:
                author_key = ref_key(item)
                if author_key:
                    batch.append((parts[1], author_key))
            if len(batch) >= 10_000:
                connection.executemany("INSERT OR IGNORE INTO work_authors(work_key, author_key) VALUES (?, ?)", batch)
                connection.commit(); links += len(batch); batch.clear()
            if scanned % args.progress_every == 0:
                rate = scanned / max(time.monotonic() - started, 0.1)
                print(f"Scanned {scanned:,} work records ({rate:,.0f}/sec), links queued/imported {links:,}", flush=True)
    if batch:
        connection.executemany("INSERT OR IGNORE INTO work_authors(work_key, author_key) VALUES (?, ?)", batch)
        connection.commit(); links += len(batch)
    total = connection.execute("SELECT COUNT(*) FROM work_authors").fetchone()[0]
    print(json.dumps({"scanned": scanned, "links_written_or_seen": links, "work_authors_in_db": total}))
    connection.close()


if __name__ == "__main__":
    main()
