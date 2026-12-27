"""Virtual Library local server (Python standard library only).

    python web/server.py --database data/library.db
"""
import argparse
import gzip
import json
import re
import struct
import sys
import time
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
    protocol_version = "HTTP/1.1"     # keep connections open between requests
    timeout = 30
    version = int(time.time())        # part of image URLs, so a restart invalidates the browser cache

    def __init__(self, *args, catalog, cache_dir, **kwargs):
        self.catalog, self.cache_dir = catalog, cache_dir
        super().__init__(*args, directory=str(WEB_ROOT), **kwargs)

    def log_message(self, fmt, *args):
        pass

    def end_headers(self):
        if not self.path.startswith("/api/"):
            self.send_header("Cache-Control", "no-cache")     # pick up code changes on reload
        super().end_headers()

    def send_body(self, body, content_type, status=200, cache="no-store", encoding=None):
        try:
            self.send_response(status)
            self.send_header("Content-Type", content_type)
            self.send_header("Content-Length", str(len(body)))
            if self.path.startswith("/api/"):
                self.send_header("Cache-Control", cache)
            if encoding:
                self.send_header("Content-Encoding", encoding)
            self.end_headers()
            self.wfile.write(body)
        except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError):
            # The browser may cancel an in-flight search when a newer keystroke arrives.
            pass

    def send_json(self, data, status=200):
        body, encoding = json.dumps(data, separators=(",", ":")).encode(), None
        if len(body) > 4096 and "gzip" in self.headers.get("Accept-Encoding", ""):
            body, encoding = gzip.compress(body, 4), "gzip"
        self.send_body(body, "application/json; charset=utf-8", status, encoding=encoding)

    def do_GET(self):
        url = urlsplit(self.path)
        if not url.path.startswith("/api/"):
            return super().do_GET()
        query = parse_qs(url.query)
        arg = lambda name: query.get(name, [""])[0]
        try:
            if url.path == "/api/layout":
                return self.send_json({**self.catalog.overview(), "version": self.version})
            if m := re.fullmatch(r"/api/spines/(\d+)/(\d+)", url.path):
                return self.spines(int(m[1]), int(m[2]))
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
        path = self.catalog.asset_path(olid, kind)
        if not path:
            return self.send_json({"error": "asset not found"}, 404)
        self.send_body(path.read_bytes(), "image/jpeg", cache="max-age=86400")

    def spines(self, cab_id, shelf):
        """All spine JPGs of one shelf in one response: u32 index length, JSON [[key, size]], JPG bytes."""
        if cab_id >= len(self.catalog.cabinets):
            return self.send_json({"error": "not found"}, 404)
        index, blobs, seen = [], [], {}
        for b in self.catalog.cabinets[cab_id]["books"]:
            if b["shelf"] != shelf or "spine" not in b["assets"]:
                continue
            path = self.catalog.asset_path(b["key"].rsplit("/", 1)[-1], "spine")
            if not path:
                continue
            if path not in seen:                 # the shared mock sample is read once
                seen[path] = path.read_bytes()
            index.append([b["key"], len(seen[path])])
            blobs.append(seen[path])
        head = json.dumps(index, separators=(",", ":")).encode()
        self.send_body(b"".join([struct.pack("<I", len(head)), head, *blobs]),
                       "application/octet-stream", cache="max-age=86400")


class Server(ThreadingHTTPServer):
    def handle_error(self, request, client_address):
        # The browser drops idle or cancelled connections (reload, closed tab, a newer search).
        # That is harmless, so don't print a traceback for it; still report real errors.
        if not isinstance(sys.exc_info()[1], ConnectionError):
            super().handle_error(request, client_address)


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
    handler = partial(Handler, catalog=catalog, cache_dir=cache)
    with Server(("127.0.0.1", args.port), handler) as server:
        print(f"Open http://localhost:{args.port} in Chrome  (Ctrl+C to stop)")
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass


if __name__ == "__main__":
    main()
