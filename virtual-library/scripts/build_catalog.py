#!/usr/bin/env python3
"""Build a local novel catalog from Open Library TSV+JSON dumps.

The dry run reads only the first N work records and writes a JSON report. The
full run streams the works dump into SQLite and optionally enriches accepted
works with English-language edition metadata.
"""

from __future__ import annotations

import argparse
import gzip
import json
import re
import sqlite3
import sys
import time
from collections import Counter
from pathlib import Path
from typing import Any, Iterable, TextIO


POSITIVE_TERMS = {
    "fiction": 4,
    "novels": 5,
    "novel": 5,
    "fantasy": 3,
    "science fiction": 3,
    "science-fiction": 3,
    "sci-fi": 3,
    "speculative fiction": 3,
    "historical fiction": 3,
    "literary fiction": 3,
    "romance fiction": 3,
    "mystery fiction": 3,
    "crime fiction": 3,
    "thriller": 2,
    "horror fiction": 3,
    "adventure fiction": 2,
    "young adult fiction": 3,
    "juvenile fiction": 3,
    "dystopian": 2,
    "litrpg": 3,
}

NEGATIVE_TERMS = {
    "cookbook": 8,
    "cookbooks": 8,
    "cooking": 6,
    "recipes": 8,
    "textbook": 8,
    "textbooks": 8,
    "study guide": 8,
    "manual": 6,
    "handbook": 5,
    "programming": 6,
    "computer science": 5,
    "academic": 5,
    "business": 5,
    "economics": 5,
    "medicine": 6,
    "medical": 6,
    "law": 5,
    "legal": 5,
    "dictionary": 8,
    "encyclopedia": 8,
    "journal": 7,
    "magazine": 7,
    "periodical": 7,
    "poetry": 4,
    "plays": 4,
    "theatre": 4,
    "theater": 4,
    "self-help": 5,
    "self help": 5,
    "religion": 4,
    "devotional": 5,
    "history and criticism": 4,
    "literary criticism": 5,
    "criticism": 4,
    "technique": 3,
}

ENGLISH_KEYS = {"/languages/eng", "/languages/en", "eng", "en"}


def open_text(path: Path) -> TextIO:
    if path.suffix == ".gz":
        return gzip.open(path, "rt", encoding="utf-8", errors="replace")
    return path.open("r", encoding="utf-8", errors="replace")


def parse_dump_line(line: str) -> dict[str, Any] | None:
    parts = line.rstrip("\n").split("\t")
    if len(parts) < 5 or not parts[0].startswith("/type/"):
        return None
    try:
        record = json.loads(parts[4])
    except json.JSONDecodeError:
        return None
    record["_key"] = parts[1]
    record["_type"] = parts[0]
    return record


def text_value(value: Any) -> str:
    if isinstance(value, str):
        return value.strip()
    if isinstance(value, dict):
        return str(value.get("value", "")).strip()
    if isinstance(value, list):
        return " ".join(text_value(item) for item in value if text_value(item)).strip()
    return ""


def ref_key(value: Any) -> str:
    if isinstance(value, str):
        return value
    if isinstance(value, dict):
        if value.get("key"):
            return str(value["key"])
        for nested in ("author", "work", "edition"):
            if nested in value:
                key = ref_key(value[nested])
                if key:
                    return key
    return ""


def list_text(values: Any) -> list[str]:
    if not isinstance(values, list):
        return []
    result = []
    for value in values:
        item = text_value(value) or ref_key(value).split("/")[-1]
        if item:
            result.append(item.replace("_", " ").strip())
    return result


def classify(record: dict[str, Any]) -> dict[str, Any]:
    title = text_value(record.get("title"))
    description = text_value(record.get("description"))
    subjects = list_text(record.get("subjects"))
    haystack = " ".join([title, description, *subjects]).lower()

    positive_hits: list[str] = []
    negative_hits: list[str] = []
    score = 0
    for term, points in POSITIVE_TERMS.items():
        if re.search(rf"(?<![a-z]){re.escape(term)}(?![a-z])", haystack):
            positive_hits.append(term)
            score += points
    for term, points in NEGATIVE_TERMS.items():
        if re.search(rf"(?<![a-z]){re.escape(term)}(?![a-z])", haystack):
            negative_hits.append(term)
            score -= points

    has_narrative_signal = bool(re.search(r"\b(novel|fiction|fantasy|story|stories|thriller|romance|horror)\b", haystack))
    accepted = score >= 4 and has_narrative_signal and not negative_hits
    if accepted:
        decision = "include"
    elif positive_hits and score >= 1:
        decision = "review"
    else:
        decision = "exclude"

    return {
        "work_key": record.get("_key", ""),
        "title": title,
        "description": description,
        "subjects": subjects,
        "cover_id": (record.get("covers") or [None])[0] if isinstance(record.get("covers"), list) else None,
        "author_keys": [ref_key(item) for item in record.get("authors", []) if ref_key(item)],
        "score": score,
        "positive_hits": positive_hits,
        "negative_hits": negative_hits,
        "decision": decision,
    }


def english_edition(record: dict[str, Any]) -> bool:
    languages = record.get("languages", [])
    keys = {ref_key(item).lower() for item in languages}
    return bool(keys & ENGLISH_KEYS)


def create_schema(connection: sqlite3.Connection) -> None:
    connection.executescript(
        """
        PRAGMA journal_mode = WAL;
        CREATE TABLE IF NOT EXISTS works (
            work_key TEXT PRIMARY KEY,
            title TEXT NOT NULL,
            description TEXT,
            first_publish_year INTEGER,
            cover_id INTEGER,
            front_cover_url TEXT,
            classification_score INTEGER NOT NULL,
            classification_reason TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS editions (
            edition_key TEXT PRIMARY KEY,
            work_key TEXT NOT NULL,
            isbn10 TEXT,
            isbn13 TEXT,
            publisher TEXT,
            publish_date TEXT,
            language TEXT NOT NULL,
            page_count INTEGER,
            physical_format TEXT,
            cover_id INTEGER,
            FOREIGN KEY(work_key) REFERENCES works(work_key)
        );
        CREATE TABLE IF NOT EXISTS authors (
            author_key TEXT PRIMARY KEY,
            name TEXT
        );
        CREATE TABLE IF NOT EXISTS work_authors (
            work_key TEXT NOT NULL,
            author_key TEXT NOT NULL,
            PRIMARY KEY(work_key, author_key)
        );
        CREATE TABLE IF NOT EXISTS work_subjects (
            work_key TEXT NOT NULL,
            subject TEXT NOT NULL,
            PRIMARY KEY(work_key, subject)
        );
        CREATE TABLE IF NOT EXISTS ratings (
            work_key TEXT PRIMARY KEY,
            average_rating REAL,
            ratings_count INTEGER
        );
        CREATE VIRTUAL TABLE IF NOT EXISTS books_fts USING fts5(
            work_key UNINDEXED, title, description, subjects, authors
        );
        """
    )


def build_report(checked: list[dict[str, Any]], limit: int) -> dict[str, Any]:
    counts = Counter(item["decision"] for item in checked)
    return {
        "dry_run": True,
        "limit": limit,
        "processed": len(checked),
        "counts": dict(counts),
        "include_rate": round(counts["include"] / len(checked), 4) if checked else 0,
        "records": checked,
    }


def dry_run(works_dump: Path, limit: int, report_path: Path, editions_dump: Path | None) -> None:
    checked: list[dict[str, Any]] = []
    with open_text(works_dump) as source:
        for line in source:
            record = parse_dump_line(line)
            if not record or record["_type"] != "/type/work":
                continue
            checked.append(classify(record))
            if len(checked) >= limit:
                break
    if editions_dump:
        candidate_keys = {item["work_key"] for item in checked}
        english_keys: set[str] = set()
        started = time.monotonic()
        line_count = 0
        print(f"Scanning editions dump for English matches ({len(candidate_keys)} works)...", file=sys.stderr, flush=True)
        with open_text(editions_dump) as source:
            for line in source:
                line_count += 1
                record = parse_dump_line(line)
                if not record or record["_type"] != "/type/edition" or not english_edition(record):
                    if line_count % 500_000 == 0:
                        elapsed = max(time.monotonic() - started, 0.1)
                        print(f"Scanned {line_count:,} edition records ({line_count / elapsed:,.0f}/sec)...", file=sys.stderr, flush=True)
                    continue
                edition_work_keys = {ref_key(item) for item in record.get("works", []) if ref_key(item)}
                english_keys.update(edition_work_keys & candidate_keys)
                if line_count % 500_000 == 0:
                    elapsed = max(time.monotonic() - started, 0.1)
                    print(f"Scanned {line_count:,} edition records ({line_count / elapsed:,.0f}/sec)...", file=sys.stderr, flush=True)
        for item in checked:
            item["english_edition_found"] = item["work_key"] in english_keys
            item["classification_decision"] = item["decision"]
            if item["decision"] == "include" and not item["english_edition_found"]:
                item["decision"] = "exclude_no_english_edition"
    report_path.parent.mkdir(parents=True, exist_ok=True)
    report_path.write_text(json.dumps(build_report(checked, limit), ensure_ascii=False, indent=2), encoding="utf-8")
    print(json.dumps({"processed": len(checked), "counts": build_report(checked, limit)["counts"], "report": str(report_path)}))


def full_build(works_dump: Path, database: Path, editions_dump: Path | None) -> None:
    if not editions_dump:
        raise SystemExit("--editions-dump is required for the strict English-only catalog build")
    database.parent.mkdir(parents=True, exist_ok=True)
    connection = sqlite3.connect(database)
    create_schema(connection)
    accepted_keys: set[str] = set()
    with open_text(works_dump) as source, connection:
        for line in source:
            record = parse_dump_line(line)
            if not record or record["_type"] != "/type/work":
                continue
            item = classify(record)
            if item["decision"] != "include":
                continue
            accepted_keys.add(item["work_key"])
            cover_id = item["cover_id"]
            cover_url = f"https://covers.openlibrary.org/b/id/{cover_id}-L.jpg" if cover_id else None
            connection.execute(
                "INSERT OR REPLACE INTO works VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
                (item["work_key"], item["title"], item["description"], record.get("first_publish_date"), cover_id, cover_url, item["score"], ", ".join(item["positive_hits"])),
            )
            connection.executemany("INSERT OR IGNORE INTO work_authors VALUES (?, ?)", [(item["work_key"], key) for key in item["author_keys"]])
            connection.executemany("INSERT OR IGNORE INTO work_subjects VALUES (?, ?)", [(item["work_key"], subject) for subject in item["subjects"]])
    connection.execute("CREATE TEMP TABLE english_work_keys (work_key TEXT PRIMARY KEY)")
    with open_text(editions_dump) as source, connection:
        for line in source:
            record = parse_dump_line(line)
            if not record or record["_type"] != "/type/edition" or not english_edition(record):
                continue
            works = [ref_key(item) for item in record.get("works", []) if ref_key(item)]
            for work_key in works:
                if work_key not in accepted_keys:
                    continue
                connection.execute("INSERT OR IGNORE INTO english_work_keys VALUES (?)", (work_key,))
                isbns10 = record.get("isbn_10") or []
                isbns13 = record.get("isbn_13") or []
                covers = record.get("covers") or []
                connection.execute(
                    "INSERT OR REPLACE INTO editions VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
                    (record["_key"], work_key, isbns10[0] if isbns10 else None, isbns13[0] if isbns13 else None, ", ".join(list_text(record.get("publishers"))), text_value(record.get("publish_date")), "en", record.get("number_of_pages"), text_value(record.get("physical_format")), covers[0] if covers else None),
                )
    connection.execute("DELETE FROM works WHERE work_key NOT IN (SELECT work_key FROM english_work_keys)")
    connection.execute("DELETE FROM work_authors WHERE work_key NOT IN (SELECT work_key FROM english_work_keys)")
    connection.execute("DELETE FROM work_subjects WHERE work_key NOT IN (SELECT work_key FROM english_work_keys)")
    connection.execute("CREATE INDEX IF NOT EXISTS idx_editions_work ON editions(work_key)")
    connection.commit()
    print(json.dumps({"database": str(database), "accepted_works": len(accepted_keys)}))


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--works-dump", type=Path, required=True)
    parser.add_argument("--editions-dump", type=Path)
    parser.add_argument("--database", type=Path, default=Path("data/library.db"))
    parser.add_argument("--dry-run", type=int, metavar="N", help="classify the first N works and stop")
    parser.add_argument("--report", type=Path, default=Path("data/dry-run-report.json"))
    args = parser.parse_args()
    if args.dry_run:
        dry_run(args.works_dump, args.dry_run, args.report, args.editions_dump)
    else:
        full_build(args.works_dump, args.database, args.editions_dump)


if __name__ == "__main__":
    main()
