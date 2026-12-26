from __future__ import annotations

import argparse
import json
import sqlite3
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlparse

ROOT = Path(__file__).resolve().parent
PROJECT = ROOT.parent
DB = PROJECT / "data" / "library.db"

SAMPLE_BOOKS = [
    {"work_key": "sample-dcc", "title": "Dungeon Crawler Carl", "authors": "Matt Dinniman", "description": "The apocalypse will be televised. Carl and Princess Donut descend into a deadly intergalactic game show.", "subjects": "LitRPG, Fantasy, Science fiction", "front_cover_url": "https://covers.openlibrary.org/b/isbn/9780593820254-L.jpg?default=false", "page_count": 480, "back_cover_path": None, "spine_path": None},
    {"work_key": "sample-dune", "title": "Dune", "authors": "Frank Herbert", "description": "A young nobleman is drawn into a struggle over the most valuable substance in the universe.", "subjects": "Science fiction, Fantasy", "front_cover_url": None, "page_count": 688, "back_cover_path": None, "spine_path": None},
]

def database_books(query: str, limit: int) -> list[dict]:
    if not DB.exists():
        return SAMPLE_BOOKS
    try:
        connection = sqlite3.connect(f"file:{DB}?mode=ro", uri=True, timeout=2)
    except sqlite3.Error:
        return SAMPLE_BOOKS
    connection.row_factory = sqlite3.Row
    try:
        pattern = f"%{query}%"
        rows = connection.execute(
            """SELECT w.work_key, w.title, w.description, w.first_publish_year,
                      w.cover_id, w.front_cover_url,
                      (SELECT GROUP_CONCAT(DISTINCT wa.author_key) FROM work_authors wa WHERE wa.work_key = w.work_key) AS authors,
                      (SELECT GROUP_CONCAT(DISTINCT ws.subject) FROM work_subjects ws WHERE ws.work_key = w.work_key) AS subjects,
                      (SELECT e.page_count FROM editions e WHERE e.work_key = w.work_key AND e.page_count IS NOT NULL LIMIT 1) AS page_count
               FROM works w
               WHERE (? = '' OR w.title LIKE ? OR w.description LIKE ? OR EXISTS (
                 SELECT 1 FROM work_subjects s WHERE s.work_key = w.work_key AND s.subject LIKE ?
               ))
               ORDER BY w.title COLLATE NOCASE LIMIT ?""",
            (query, pattern, pattern, pattern, limit),
        ).fetchall()
        if not rows:
            return SAMPLE_BOOKS
        return [dict(row) | {"back_cover_path": None, "spine_path": None} for row in rows]
    except sqlite3.Error:
        return SAMPLE_BOOKS
    finally:
        connection.close()

class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(ROOT), **kwargs)

    def send_json(self, payload, status=200):
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Access-Control-Allow-Origin", "*")
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        parsed = urlparse(self.path)
        if parsed.path == "/api/health":
            self.send_json({"ok": True, "database": str(DB), "database_exists": DB.exists()})
            return
        if parsed.path == "/api/books":
            params = parse_qs(parsed.query)
            query = params.get("q", [""])[0].strip()
            limit = min(max(int(params.get("limit", ["250"])[0]), 1), 1000)
            self.send_json({"books": database_books(query, limit), "database_exists": DB.exists()})
            return
        super().do_GET()

def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--port", type=int, default=8000)
    args = parser.parse_args()
    print(f"Virtual Library: http://localhost:{args.port}")
    ThreadingHTTPServer(("127.0.0.1", args.port), Handler).serve_forever()

if __name__ == "__main__":
    main()
