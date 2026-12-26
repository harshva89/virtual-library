"""Generate spine.jpg and back.jpg for library books, styled after each front cover.

    pip install pillow numpy easyocr      (easyocr is optional but strongly recommended)

    # try five books first, fetching their front covers
    python scripts/generate_covers.py --limit 5 --download --contact you@example.com

    # the curated shelf list (table library_books in data/app.db)
    python scripts/generate_covers.py --app-db data/app.db --download --contact you@example.com

Output: data/covers/<OLID>/{front.jpg, spine.jpg, back.jpg, meta.json}
Safe to stop and re-run: finished books are skipped (use --force to redo them).
"""
import argparse
import colorsys
import difflib
import json
import re
import shutil
import sqlite3
import sys
import time
import urllib.error
import urllib.request
import zlib
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont, ImageOps

HEIGHT = 1536          # pixel height of every generated surface
COVER_RATIO = 0.66     # width / height, same as the 3D book in web/js/inspect.js


# ---------- book dimensions: keep identical to catalog.py ----------
def thickness_for(pages):
    pages = pages if pages and pages > 0 else 300
    return round(min(0.09, max(0.02, 0.008 + pages * 0.00009)), 4)


def height_for(work_key):
    return round(0.27 + (zlib.crc32(work_key.encode()) % 90) / 1000, 3)


# ---------- fonts ----------
FONT_FILES = {
    # style: (regular candidates, bold candidates). First one found wins.
    "serif": (["georgia.ttf", "DejaVuSerif.ttf"], ["georgiab.ttf", "DejaVuSerif-Bold.ttf"]),
    "sans": (["segoeui.ttf", "arial.ttf", "DejaVuSans.ttf"], ["segoeuib.ttf", "arialbd.ttf", "DejaVuSans-Bold.ttf"]),
    "classic": (["pala.ttf", "times.ttf", "DejaVuSerif.ttf"], ["palab.ttf", "timesbd.ttf", "DejaVuSerif-Bold.ttf"]),
    "condensed": (["arialn.ttf", "DejaVuSansCondensed.ttf", "DejaVuSans.ttf"],
                  ["bahnschrift.ttf", "arialnb.ttf", "DejaVuSansCondensed-Bold.ttf", "DejaVuSans-Bold.ttf"]),
}
FONT_DIRS = [Path("assets/fonts"), Path("C:/Windows/Fonts"), Path("/usr/share/fonts"),
             Path("/Library/Fonts"), Path("/System/Library/Fonts/Supplemental")]
_font_paths, _fonts = {}, {}


def find_font(style, bold):
    if (style, bold) not in _font_paths:
        for name in FONT_FILES[style][bold]:
            for folder in FONT_DIRS:
                if folder.is_dir():
                    hit = folder / name if (folder / name).exists() else next(folder.rglob(name), None)
                    if hit:
                        _font_paths[(style, bold)] = str(hit)
                        break
            if (style, bold) in _font_paths:
                break
        else:
            sys.exit(f"No font found for '{style}'. Put .ttf files in assets/fonts ({FONT_FILES[style][bold]}).")
    return _font_paths[(style, bold)]


def font(style, bold, size):
    key = (style, bold, size)
    if key not in _fonts:
        _fonts[key] = ImageFont.truetype(find_font(style, bold), size)
    return _fonts[key]


# Used when nothing better is known; override per book by editing meta.json "style" and re-running with --force.
GENRE_STYLE = {"science fiction": "sans", "thriller": "condensed", "mystery": "condensed", "horror": "classic",
               "fantasy": "classic", "historical": "classic", "romance": "serif"}


def style_for(subjects):
    text = " ".join(subjects).lower()
    return next((s for needle, s in GENRE_STYLE.items() if needle in text), "serif")


# ---------- colour ----------
def luminance(c):
    def lin(v):
        v /= 255
        return v / 12.92 if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4
    return 0.2126 * lin(c[0]) + 0.7152 * lin(c[1]) + 0.0722 * lin(c[2])


def contrast(a, b):
    hi, lo = sorted((luminance(a), luminance(b)), reverse=True)
    return (hi + 0.05) / (lo + 0.05)


def readable(colour, bg, minimum=4.5):
    """Keep the cover's text colour, lightening or darkening it only as far as legibility needs."""
    target = (255, 255, 255) if contrast((255, 255, 255), bg) >= contrast((0, 0, 0), bg) else (0, 0, 0)
    for step in range(11):
        mixed = tuple(round(c + (t - c) * step / 10) for c, t in zip(colour, target))
        if contrast(mixed, bg) >= minimum:
            return mixed
    return target


def palette(img, colours=6):
    """[(share, rgb)] most common first."""
    small = img.resize((160, max(1, round(160 * img.height / img.width))))
    q = small.quantize(colours, method=Image.Quantize.MEDIANCUT)
    pal = q.getpalette()
    counts = sorted(q.getcolors(), reverse=True)
    total = sum(n for n, _ in counts)
    return [(n / total, tuple(pal[i * 3:i * 3 + 3])) for n, i in counts]


def background_of(front):
    """A real spine continues from the left edge of the front cover."""
    strip = front.crop((0, 0, max(1, front.width // 12), front.height))
    return palette(strip, 4)[0][1]


def accent_of(front, bg):
    def score(item):
        share, c = item
        saturation = colorsys.rgb_to_hsv(*(v / 255 for v in c))[1]
        return contrast(c, bg) * (1 + saturation) * share ** 0.25
    return max(palette(front, 8), key=score)[1]


# ---------- optional OCR: where are the title/author and what colour are they? ----------
def load_ocr(disabled):
    if disabled:
        return None
    try:
        import easyocr
    except ImportError:
        print("easyocr not installed: text colour and size will be estimated from the palette.")
        return None
    return easyocr.Reader(["en"], verbose=False)     # uses a GPU automatically when available


def similar(found, wanted):
    words = re.findall(r"[a-z0-9]+", found.lower())
    targets = re.findall(r"[a-z0-9]+", wanted.lower())
    if not words or not targets:
        return False
    hits = sum(1 for w in words if difflib.get_close_matches(w, targets, 1, 0.75))
    return hits / len(words) >= 0.5


def text_colour(front, box):
    """Split the pixels inside a text box in two groups; the one rarer on the box edge is the lettering."""
    crop = np.asarray(front.crop(box), dtype=np.float32)
    if crop.size == 0 or min(crop.shape[:2]) < 3:
        return None
    pixels = crop.reshape(-1, 3)
    lum = pixels @ np.array([0.299, 0.587, 0.114], dtype=np.float32)
    centres = pixels[[lum.argmin(), lum.argmax()]].copy()
    for _ in range(8):
        label = ((pixels[:, None] - centres[None]) ** 2).sum(2).argmin(1)
        for k in (0, 1):
            if (label == k).any():
                centres[k] = np.median(pixels[label == k], axis=0)
    grid = label.reshape(crop.shape[:2])
    edge = np.concatenate([grid[0], grid[-1], grid[:, 0], grid[:, -1]])
    ink = 0 if (edge == 0).mean() < (edge == 1).mean() else 1
    return tuple(int(v) for v in centres[ink])


def detect_text(reader, front, title, author):
    """{'title': (rgb, line_height_fraction), 'author': (...)} for whatever could be read."""
    if reader is None:
        return {}
    found = {}
    for quad, text, confidence in reader.readtext(np.asarray(front)):
        if confidence < 0.3:
            continue
        xs, ys = [p[0] for p in quad], [p[1] for p in quad]
        box = (max(0, int(min(xs))), max(0, int(min(ys))), min(front.width, int(max(xs))), min(front.height, int(max(ys))))
        role = "title" if similar(text, title) else "author" if similar(text, author) else None
        if role:
            size = (box[3] - box[1]) / front.height
            if role not in found or size > found[role][1]:
                colour = text_colour(front, box)
                if colour:
                    found[role] = (colour, size)
    return found


# ---------- text fitting: nothing is ever drawn outside its box ----------
def text_width(f, text):
    left, _, right, _ = f.getbbox(text)
    return max(f.getlength(text), right - left)


def wrap(text, f, width):
    lines, line = [], ""
    for word in text.split():
        candidate = f"{line} {word}".strip()
        if text_width(f, candidate) <= width:
            line = candidate
            continue
        if line:
            lines.append(line)
        line = word
        while len(line) > 1 and text_width(f, line) > width:      # one very long word
            cut = len(line) - 1
            while cut > 1 and text_width(f, line[:cut] + "-") > width:
                cut -= 1
            lines.append(line[:cut] + "-")
            line = line[cut:]
    return lines + ([line] if line else [])


def fit(text, style, bold, box_w, box_h, start, max_lines, minimum=12):
    """Largest size <= start that fits; at the minimum size the text is shortened with an ellipsis."""
    size = max(minimum, int(start))
    while True:
        f = font(style, bold, size)
        ascent, descent = f.getmetrics()
        line_h = int((ascent + descent) * 1.08)
        lines = wrap(text, f, box_w)
        room = min(max_lines, box_h // line_h)
        broke_word = any(l.endswith("-") and l not in text for l in lines)
        if len(lines) <= room and not (broke_word and size > minimum):
            return f, lines, line_h
        if size <= minimum:
            break
        size = max(minimum, int(size * 0.93))
    if room < 1:
        return f, [], line_h
    lines = lines[:room]
    last = lines[-1].rstrip(" -.,;:")
    while last and text_width(f, last + "…") > box_w:
        last = last[:-1].rstrip()
    lines[-1] = last + "…"
    return f, lines, line_h


def draw_block(canvas, box, text, style, bold, colour, start, max_lines, align="center", valign="middle"):
    """Draw into a layer exactly the size of the box, so pixels cannot leak out of it."""
    x0, y0, x1, y1 = (int(v) for v in box)
    w, h = x1 - x0, y1 - y0
    if w < 8 or h < 8 or not text:
        return 0
    f, lines, line_h = fit(text, style, bold, w - 4, h, start, max_lines, minimum=min(12, h // 2))
    layer = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)
    used = line_h * len(lines)
    y = 0 if valign == "top" else (h - used) // 2
    for line in lines:
        left, _, right, _ = f.getbbox(line)
        x = 2 - left if align == "left" else (w - (right - left)) // 2 - left
        d.text((x, y), line, font=f, fill=colour + (255,))
        y += line_h
    canvas.paste(layer, (x0, y0), layer)
    return used


# ---------- surfaces ----------
def make_spine(book, look):
    width = max(48, round(book["t"] / book["h"] * HEIGHT))
    bg = look["bg"]
    # lay the spine out sideways (length x width), then rotate so it reads top to bottom
    flat = Image.new("RGB", (HEIGHT, width), bg)
    d = ImageDraw.Draw(flat)
    rule = look["accent"]
    for x in (48, 66, HEIGHT - 52, HEIGHT - 70):
        d.rectangle([x, 0, x + 4, width], fill=rule)
    pad = max(5, int(width * 0.12))
    thick = width - 2 * pad
    title_px = min(thick * 0.62, look["title_size"] * HEIGHT) if look["title_size"] else thick * 0.55
    title_px = max(title_px, thick * 0.4)
    draw_block(flat, (110, pad, int(HEIGHT * 0.66), width - pad), book["title"].split(":")[0].strip(), look["style"], True,
               look["title_colour"], title_px, max_lines=2 if width >= 80 else 1)
    draw_block(flat, (int(HEIGHT * 0.69), pad, HEIGHT - 110, width - pad), book["author"], look["style"], False,
               look["author_colour"], title_px * 0.72, max_lines=2 if width >= 140 else 1)
    return flat.rotate(-90, expand=True)


def clean_synopsis(text):
    if not text:
        return "No synopsis is available for this edition."
    text = re.split(r"\n\s*-{3,}|\(\[source\]|\bSee also:|\bContains:", text)[0]
    text = re.sub(r"\[([^\]]+)\](\([^)]*\)|\[\d+\])", r"\1", text)      # markdown links
    text = re.sub(r"https?://\S+|\[\d+\]:?|[*_#>]", "", text)
    text = " ".join(text.split())
    if len(text) > 900:
        cut = text[:900]
        end = max(cut.rfind(". "), cut.rfind("! "), cut.rfind("? "))
        text = cut[:end + 1] if end > 300 else cut.rsplit(" ", 1)[0] + "…"
    return text or "No synopsis is available for this edition."


def make_back(book, look, front):
    w = round(HEIGHT * COVER_RATIO)
    bg = look["bg"]
    canvas = Image.new("RGB", (w, HEIGHT), bg)
    if front is not None:          # a faint echo of the artwork
        echo = ImageOps.fit(front, (w, HEIGHT)).filter(ImageFilter.GaussianBlur(45))
        canvas = Image.blend(canvas, ImageOps.mirror(echo), 0.12)
    margin = int(w * 0.09)
    title_px = min(96, max(52, (look["title_size"] or 0.06) * HEIGHT * 0.7))
    y = margin
    y += draw_block(canvas, (margin, y, w - margin, y + 250), book["title"], look["style"], True,
                    look["title_colour"], title_px, 3, valign="top") + 18
    y += draw_block(canvas, (margin, y, w - margin, y + 110), book["author"], look["style"], False,
                    look["author_colour"], title_px * 0.6, 2, valign="top") + 30
    ImageDraw.Draw(canvas).rectangle([w // 2 - 90, y, w // 2 + 90, y + 4], fill=look["accent"])
    body_bottom = HEIGHT - 230
    draw_block(canvas, (margin, y + 40, w - margin, body_bottom), clean_synopsis(book["description"]),
               look["style"], False, look["body_colour"], 40, 40, align="left", valign="top")
    if book["isbn"]:
        box = (w - margin - 320, HEIGHT - 180, w - margin, HEIGHT - margin)
        ImageDraw.Draw(canvas).rectangle(box, fill=(255, 255, 255))
        draw_block(canvas, (box[0] + 10, box[1] + 8, box[2] - 10, box[3] - 8), f"ISBN {book['isbn']}",
                   "sans", False, (20, 20, 20), 30, 2)
    return canvas


def look_for(book, front, reader, style):
    if front is None:
        hue = (zlib.crc32(book["key"].encode()) % 360) / 360
        bg = tuple(int(v * 255) for v in colorsys.hls_to_rgb(hue, 0.22, 0.4))
        accent, text = (214, 180, 110), {}
    else:
        bg = background_of(front)
        accent = accent_of(front, bg)
        text = detect_text(reader, front, book["title"], book["author"])
    title_colour = readable(text.get("title", (accent,))[0], bg)
    author_colour = readable(text["author"][0] if "author" in text else title_colour, bg)
    return {
        "bg": bg, "accent": readable(accent, bg, 2.0), "style": style,
        "title_colour": title_colour, "author_colour": author_colour,
        "body_colour": readable((236, 230, 214) if luminance(bg) < 0.35 else (35, 30, 25), bg, 7),
        "title_size": text["title"][1] if "title" in text else None,
        "ocr_matched": sorted(text),
    }


# ---------- data ----------
def select_keys(args, con):
    if args.key:
        return [k if k.startswith("/works/") else f"/works/{k}" for k in args.key]
    if args.keys_file:
        return [l.strip() for l in Path(args.keys_file).read_text(encoding="utf-8").splitlines() if l.strip()]
    if args.app_db:
        app = sqlite3.connect(args.app_db)
        keys = [r[0] for r in app.execute("SELECT work_key FROM library_books ORDER BY score DESC")]
        app.close()
        return keys[:args.limit] if args.limit else keys
    if args.limit:
        return [r[0] for r in con.execute(
            "SELECT work_key FROM works WHERE cover_id > 0 LIMIT ?", (args.limit,))]
    sys.exit("Choose books with --app-db, --keys-file, --key or --limit.")


def load_book(con, key):
    w = con.execute("SELECT title, description, cover_id FROM works WHERE work_key=?", (key,)).fetchone()
    if not w:
        return None
    author = con.execute(
        "SELECT a.name FROM work_authors wa JOIN authors a USING(author_key) WHERE wa.work_key=? ORDER BY wa.rowid LIMIT 1",
        (key,)).fetchone()
    editions = con.execute(
        "SELECT page_count, cover_id, isbn13, isbn10 FROM editions WHERE work_key=?", (key,)).fetchall()
    pages = sorted(e[0] for e in editions if e[0] and 20 <= e[0] <= 3000)
    cover = w[2] if w[2] and w[2] > 0 else next((e[1] for e in editions if e[1] and e[1] > 0), None)
    return {
        "key": key, "title": " ".join(w[0].split()), "author": author[0] if author and author[0] else "Unknown author",
        "description": w[1], "cover": cover,
        "isbn": next((e[2] or e[3] for e in editions if e[2] or e[3]), None),
        "t": thickness_for(pages[len(pages) // 2] if pages else None), "h": height_for(key),
        "subjects": [r[0] for r in con.execute("SELECT subject FROM work_subjects WHERE work_key=?", (key,))],
    }


class Blocked(Exception):
    pass


def get_front(book, folder, args):
    path = folder / "front.jpg"
    if not path.exists() and book["cover"]:
        cached = Path(args.database).parent / "cover-cache" / f"{book['cover']}.jpg"   # filled by server.py
        if cached.exists():
            shutil.copyfile(cached, path)
        elif args.download:
            request = urllib.request.Request(
                f"https://covers.openlibrary.org/b/id/{book['cover']}-L.jpg?default=false",
                headers={"User-Agent": f"VirtualLibrary/1.0 ({args.contact})"})
            try:
                with urllib.request.urlopen(request, timeout=20) as response:
                    path.write_bytes(response.read(5_000_000))
            except urllib.error.HTTPError as error:
                if error.code in (403, 429):
                    raise Blocked(f"Open Library answered {error.code}. Stop, wait, and use a longer --delay.")
                if error.code != 404:
                    raise
            finally:
                time.sleep(args.delay)
    if path.exists():
        with Image.open(path) as image:
            return image.convert("RGB")
    return None


def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--database", default="data/library.db")
    p.add_argument("--app-db", help="database with a library_books(work_key) table")
    p.add_argument("--keys-file", help="text file, one /works/OL...W per line")
    p.add_argument("--key", nargs="+", help="specific work keys or OLIDs")
    p.add_argument("--limit", type=int)
    p.add_argument("--out", default="data/covers")
    p.add_argument("--download", action="store_true", help="fetch missing front covers from Open Library")
    p.add_argument("--contact", default="", help="your email, sent with download requests")
    p.add_argument("--delay", type=float, default=1.5, help="seconds between downloads")
    p.add_argument("--no-ocr", action="store_true")
    p.add_argument("--force", action="store_true", help="redo spines and backs that already exist")
    args = p.parse_args()
    if args.download and not args.contact:
        p.error("--download needs --contact so Open Library can reach you")

    con = sqlite3.connect(f"{Path(args.database).resolve().as_uri()}?mode=ro", uri=True)
    keys = select_keys(args, con)
    reader = load_ocr(args.no_ocr)
    done = skipped = failed = 0
    for number, key in enumerate(keys, 1):
        olid = key.rsplit("/", 1)[-1]
        if not re.fullmatch(r"OL\w+", olid):
            print("Bad key, skipped:", key)
            continue
        folder = Path(args.out) / olid
        meta_path = folder / "meta.json"
        if meta_path.exists() and not args.force:
            old = json.loads(meta_path.read_text(encoding="utf-8"))
            # redo books that were generated before their front cover had been fetched
            if old.get("has_front") or not args.download:
                skipped += 1
                continue
        try:
            book = load_book(con, key)
            if not book:
                print("Not in database:", key)
                failed += 1
                continue
            folder.mkdir(parents=True, exist_ok=True)
            front = get_front(book, folder, args)
            old = json.loads(meta_path.read_text(encoding="utf-8")) if meta_path.exists() else {}
            look = look_for(book, front, reader, old.get("style") or style_for(book["subjects"]))
            make_spine(book, look).save(folder / "spine.jpg", quality=90)
            make_back(book, look, front).save(folder / "back.jpg", quality=90)
            meta = {k: ("#%02x%02x%02x" % v if isinstance(v, tuple) else v) for k, v in look.items()}
            meta_path.write_text(json.dumps({**meta, "has_front": front is not None}), encoding="utf-8")
            done += 1
        except Blocked as error:
            print(error)
            break
        except Exception as error:      # one bad cover must not stop a long run
            print(f"{key}: {error!r}")
            failed += 1
        if number % 50 == 0:
            print(f"{number}/{len(keys)}  generated {done}, skipped {skipped}, failed {failed}")
    print(f"Finished: generated {done}, skipped {skipped}, failed {failed}. Output in {args.out}")


if __name__ == "__main__":
    main()


