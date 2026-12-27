"""Virtual Library local server (Python standard library only).

    python web/server.py --database data/library.db
"""
import argparse
import json
import re
import urllib.request
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlsplit

from catalog import Catalog

WEB_ROOT = Path(__file__).resolve().parent
PROJECT_ROOT = WEB_ROOT.parent


class Handler(SimpleHTTPRequestHandler):
    extensions_map = {**SimpleHTTPRequestHandler.extensions_map, ".js": "text/javascript", ".css": "text/css"}

    def __init__(self, *args, catalog, cache_dir, covers_dir, **kwargs):
        self.catalog, self.cache_dir, self.covers_dir = catalog, cache_dir, covers_dir
        super().__init__(*args, directory=str(WEB_ROOT), **kwargs)

    def log_message(self, fmt, *args):
        pass

    def send_body(self, body, content_type, status=200, cache="no-store"):
        try:
            self.send_response(status)
            self.send_header("Content-Type", content_type)
            self.send_header("Content-Length", str(len(body)))
            self.send_header("Cache-Control", cache)
            self.end_headers()
            self.wfile.write(body)
        except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError):
            # The browser may cancel an in-flight search when a newer keystroke arrives.
            pass

    def send_json(self, data, status=200):
        self.send_body(json.dumps(data).encode(), "application/json; charset=utf-8", status)

    def do_GET(self):
        url = urlsplit(self.path)
        if not url.path.startswith("/api/"):
            return super().do_GET()
        query = parse_qs(url.query)
        arg = lambda name: query.get(name, [""])[0]
        try:
            if url.path == "/api/layout":
                return self.send_json(self.catalog.overview())
            if m := re.fullmatch(r"/api/cabinet/(\d+)", url.path):
                i = int(m[1])
                if i < len(self.catalog.cabinets):
                    return self.send_json(self.catalog.cabinet(i))
            if url.path == "/api/search":
                return self.send_json(self.catalog.search(arg("q")[:100]))
            if url.path == "/api/book":
                book = self.catalog.detail(arg("key"))
                if book:
                    return self.send_json(book)
            if m := re.fullmatch(r"/api/cover/(\d+)", url.path):
                return self.cover(int(m[1]))
            if m := re.fullmatch(r"/api/asset/((?:OL|MOCK)\w+)/(front|spine|back)", url.path):
                return self.asset(m[1], m[2])
            self.send_json({"error": "not found"}, 404)
        except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError):
            # Client disconnected before the response completed; this is normal for aborted searches.
            return
        except Exception as exc:  # keep the server alive, report to the console
            print("API error:", self.path, repr(exc))
            self.send_json({"error": "server error"}, 500)

    def cover(self, cover_id):
        """Fetch a cover from Open Library once, then serve it from data/cover-cache."""
        path = self.cache_dir / f"{cover_id}.jpg"
        if not path.exists():
            try:
                req = urllib.request.Request(
                    f"https://covers.openlibrary.org/b/id/{cover_id}-L.jpg?default=false",
                    headers={"User-Agent": "VirtualLibrary/1.0 (local hobby app)"})
                with urllib.request.urlopen(req, timeout=10) as res:
                    data = res.read(5_000_000)
                self.cache_dir.mkdir(parents=True, exist_ok=True)
                path.write_bytes(data)
            except OSError:
                return self.send_json({"error": "no cover"}, 404)
        self.send_body(path.read_bytes(), "image/jpeg", cache="max-age=86400")

    def asset(self, olid, kind):
        path = (self.covers_dir / olid / f"{kind}.jpg").resolve()
        root = self.covers_dir.resolve()
        if not path.is_file():
            sample = (root / "_sample" / f"{kind}.jpg").resolve()
            if root in sample.parents and sample.is_file():
                path = sample
        if root not in path.parents or not path.is_file():
            return self.send_json({"error": "asset not found"}, 404)
        self.send_body(path.read_bytes(), "image/jpeg", cache="max-age=86400")


def main():
    p = argparse.ArgumentParser(description="Run the Virtual Library")
    p.add_argument("--database", default=str(PROJECT_ROOT / "data" / "library.db"))
    p.add_argument("--app-db", default=str(PROJECT_ROOT / "data" / "app.db"))
    p.add_argument("--covers-dir", help="cover asset root; use data/mock-covers for the mock setup")
    p.add_argument("--port", type=int, default=8000)
    args = p.parse_args()

    print(f"Loading catalog from {args.database} ...")
    try:
        catalog = Catalog(args.database, args.app_db, args.covers_dir)
    except Exception as exc:
        raise SystemExit(f"Could not load the catalog: {exc}")
    print(f"{len(catalog.books):,} curated books, {len(catalog.cabinets):,} cabinets, {catalog.hall_count} hall(s).")
    if not catalog.books:
        print("The shelves will be empty. If build_catalog.py is still running, restart this once it finishes.")

    cache = Path(args.database).resolve().parent / "cover-cache"
    covers = Path(args.covers_dir).resolve() if args.covers_dir else Path(args.database).resolve().parent / "covers"
    handler = partial(Handler, catalog=catalog, cache_dir=cache, covers_dir=covers)
    with ThreadingHTTPServer(("127.0.0.1", args.port), handler) as server:
        print(f"Open http://localhost:{args.port} in Chrome  (Ctrl+C to stop)")
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass


if __name__ == "__main__":
    main()
