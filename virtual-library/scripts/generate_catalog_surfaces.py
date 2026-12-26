#!/usr/bin/env python3
"""Generate local spine and back-cover images for the catalog.

This is a deterministic Pillow batch job, not an LLM/image-generation job.
It is safe to stop and resume: generated paths are stored in a separate
book_surfaces table and existing complete records are skipped by default.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import re
import sqlite3
import sys
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

from PIL import Image

PROJECT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(PROJECT))
from generate_book_surfaces import draw_back, draw_spine, download, palette  # noqa: E402


def slug(value: str) -> str:
    value = re.sub(r"[^a-z0-9]+", "-", value.casefold()).strip("-")
    return value[:80] or "untitled"


def safe_synopsis(value: str | None, limit: int = 1800) -> str:
    text = re.sub(r"\s+", " ", value or "").strip()
    if len(text) <= limit:
        return text
    clipped = text[:limit].rsplit(" ", 1)[0].rstrip(".,;:")
    return f"{clipped}…"


def create_surface_table(connection: sqlite3.Connection) -> None:
    connection.execute(
        """CREATE TABLE IF NOT EXISTS book_surfaces (
            work_key TEXT PRIMARY KEY,
            front_cover_path TEXT,
            spine_path TEXT,
            back_cover_path TEXT,
            generated_at TEXT NOT NULL,
            FOREIGN KEY(work_key) REFERENCES works(work_key)
        )"""
    )
    connection.commit()


def author_for(connection: sqlite3.Connection, work_key: str) -> str:
    rows = connection.execute(
        """SELECT a.name FROM work_authors wa
           LEFT JOIN authors a ON a.author_key = wa.author_key
           WHERE wa.work_key = ? ORDER BY wa.rowid LIMIT 3""",
        (work_key,),
    ).fetchall()
    names = [row[0] for row in rows if row[0]]
    return ", ".join(names) if names else "Unknown author"


def main() -> None:
    parser = argparse.ArgumentParser(description="Generate resumable local book surfaces from the SQLite catalog")
    parser.add_argument("--database", type=Path, default=PROJECT / "data" / "library.db")
    parser.add_argument("--output-dir", type=Path, default=PROJECT / "data" / "book-surfaces")
    parser.add_argument("--limit", type=int, help="process at most this many books")
    parser.add_argument("--force", action="store_true", help="regenerate existing complete surfaces")
    parser.add_argument("--report", type=Path, default=PROJECT / "data" / "surface-build-report.json")
    args = parser.parse_args()

    args.database = args.database.resolve()
    args.output_dir = args.output_dir.resolve()
    args.report = args.report.resolve()
    args.output_dir.mkdir(parents=True, exist_ok=True)
    args.report.parent.mkdir(parents=True, exist_ok=True)
    connection = sqlite3.connect(args.database)
    connection.row_factory = sqlite3.Row
    create_surface_table(connection)
    rows = connection.execute(
        """SELECT w.work_key, w.title, w.description, w.front_cover_url,
                  s.spine_path, s.back_cover_path
           FROM works w LEFT JOIN book_surfaces s ON s.work_key = w.work_key
           ORDER BY w.title COLLATE NOCASE"""
    ).fetchall()
    if args.limit:
        rows = rows[:args.limit]

    report = {"processed": 0, "generated": 0, "skipped": 0, "failed": 0, "items": []}
    for number, row in enumerate(rows, 1):
        key, title = row["work_key"], row["title"] or "Untitled"
        existing_complete = row["spine_path"] and row["back_cover_path"]
        if existing_complete and not args.force:
            report["skipped"] += 1
            continue
        report["processed"] += 1
        folder = args.output_dir / f"{slug(title)}-{hashlib.sha1(key.encode()).hexdigest()[:10]}"
        folder.mkdir(parents=True, exist_ok=True)
        front_path = folder / "front-cover.jpg"
        spine_path = folder / "spine.png"
        back_path = folder / "back-cover.png"
        item = {"work_key": key, "title": title, "status": "skipped"}
        try:
            url = row["front_cover_url"]
            if not url:
                item["reason"] = "missing front cover URL"
                report["skipped"] += 1
                report["items"].append(item)
                continue
            if not front_path.exists():
                request = urllib.request.Request(url, headers={"User-Agent": "VirtualLibrary/1.0 (local hobby app)"})
                with urllib.request.urlopen(request, timeout=30) as response:
                    front_path.write_bytes(response.read(8_000_000))
            cover = Image.open(front_path)
            colors = palette(cover)
            author = author_for(connection, key)
            synopsis = safe_synopsis(row["description"])
            draw_spine(title, author, colors, spine_path)
            draw_back(title, author, synopsis or "Synopsis unavailable.", colors, back_path)
            now = datetime.now(timezone.utc).isoformat()
            connection.execute(
                """INSERT OR REPLACE INTO book_surfaces
                   (work_key, front_cover_path, spine_path, back_cover_path, generated_at)
                   VALUES (?, ?, ?, ?, ?)""",
                (key, str(front_path.relative_to(PROJECT)), str(spine_path.relative_to(PROJECT)), str(back_path.relative_to(PROJECT)), now),
            )
            connection.commit()
            report["generated"] += 1
            item.update({"status": "generated", "spine_path": str(spine_path), "back_cover_path": str(back_path)})
            print(f"[{number}/{len(rows)}] generated {title}", flush=True)
        except Exception as exc:  # keep the batch moving; details go into the report
            report["failed"] += 1
            item.update({"status": "failed", "error": f"{type(exc).__name__}: {exc}"})
            print(f"[{number}/{len(rows)}] failed {title}: {exc}", file=sys.stderr, flush=True)
        report["items"].append(item)

    args.report.write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
    print(json.dumps({k: report[k] for k in ("processed", "generated", "skipped", "failed")}, ensure_ascii=False))
    connection.close()


if __name__ == "__main__":
    main()
