#!/usr/bin/env python3
"""Generate deterministic book textures from a front-cover image.

This first version generates a spine and back-cover PNG for one book.
It does not use an LLM or image-generation model. Text is drawn exactly.
"""

from __future__ import annotations

import argparse
import re
import textwrap
import urllib.request
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont, ImageFilter


DEFAULT_COVER_URL = "https://covers.openlibrary.org/b/isbn/9780593820254-L.jpg?default=false"
DEFAULT_TITLE = "Dungeon Crawler Carl"
DEFAULT_AUTHOR = "Matt Dinniman"
DEFAULT_SYNOPSIS = (
    "#1 NEW YORK TIMES BESTSELLER • The apocalypse will be televised! "
    "Welcome to the first book in the wildly popular and addictive Dungeon Crawler Carl "
    "series—now with bonus material exclusive to this print edition.\n\n"
    "You know what's worse than breaking up with your girlfriend? Being stuck with her "
    "prize-winning show cat. And you know what's worse than that? An alien invasion, the "
    "destruction of all man-made structures on Earth, and the systematic exploitation of "
    "all the survivors for a sadistic intergalactic game show. That's what.\n\n"
    "Join Coast Guard vet Carl and his ex-girlfriend's cat, Princess Donut, as they try to "
    "survive the end of the world—or just get to the next level—in a video game–like, "
    "trap-filled fantasy dungeon. A dungeon that's actually the set of a reality television "
    "show with countless viewers across the galaxy. Exploding goblins. Magical potions. "
    "Deadly, drug-dealing llamas. This ain't your ordinary game show.\n\n"
    "Welcome, Crawler. Welcome to the Dungeon. Survival is optional. Keeping the viewers "
    "entertained is not."
)


def font(size: int, bold: bool = False) -> ImageFont.FreeTypeFont | ImageFont.ImageFont:
    candidates = [
        Path("C:/Windows/Fonts/arialbd.ttf" if bold else "C:/Windows/Fonts/arial.ttf"),
        Path("C:/Windows/Fonts/georgiab.ttf" if bold else "C:/Windows/Fonts/georgia.ttf"),
        Path("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf" if bold else "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf"),
    ]
    for path in candidates:
        if path.exists():
            return ImageFont.truetype(str(path), size)
    return ImageFont.load_default()


def download(url: str, destination: Path) -> None:
    request = urllib.request.Request(url, headers={"User-Agent": "VirtualLibraryPrototype/0.1"})
    with urllib.request.urlopen(request, timeout=30) as response:
        destination.write_bytes(response.read())


def palette(cover: Image.Image) -> tuple[tuple[int, int, int], tuple[int, int, int]]:
    small = cover.convert("RGB").resize((32, 32))
    colors = small.getcolors(32 * 32) or []
    colors.sort(reverse=True)
    base = colors[0][1] if colors else (30, 30, 40)
    accent = max(colors, key=lambda item: sum(abs(a - b) for a, b in zip(item[1], base)))[1] if colors else (220, 60, 140)
    return base, accent


def fit_cover(cover: Image.Image, size: tuple[int, int]) -> Image.Image:
    image = cover.convert("RGB").copy()
    image.thumbnail(size, Image.Resampling.LANCZOS)
    canvas = Image.new("RGB", size, (15, 17, 24))
    canvas.paste(image, ((size[0] - image.width) // 2, (size[1] - image.height) // 2))
    return canvas


def wrap(draw: ImageDraw.ImageDraw, text: str, face, max_width: int) -> list[str]:
    lines: list[str] = []
    for paragraph in text.splitlines():
        if not paragraph.strip():
            lines.append("")
            continue
        words = paragraph.split()
        current = ""
        for word in words:
            candidate = f"{current} {word}".strip()
            if draw.textlength(candidate, font=face) <= max_width:
                current = candidate
            else:
                if current:
                    lines.append(current)
                current = word
        if current:
            lines.append(current)
    return lines


def draw_back(title: str, author: str, synopsis: str, colors: tuple, destination: Path) -> None:
    width, height = 900, 1350
    base, accent = colors
    image = Image.new("RGB", (width, height), tuple(max(0, int(c * 0.55)) for c in base))
    draw = ImageDraw.Draw(image)
    for y in range(height):
        t = y / height
        color = tuple(int(base[i] * (1 - t) + (accent[i] * 0.28) * t) for i in range(3))
        draw.line((0, y, width, y), fill=color)
    glow = Image.new("RGBA", (width, height), (0, 0, 0, 0))
    glow_draw = ImageDraw.Draw(glow)
    glow_draw.ellipse((220, 690, 690, 1160), fill=(*accent, 110))
    glow = glow.filter(ImageFilter.GaussianBlur(55))
    image = Image.alpha_composite(image.convert("RGBA"), glow).convert("RGB")
    draw = ImageDraw.Draw(image)

    margin = 70
    body = font(24)
    closing = font(25, bold=True)
    lead_face = font(37, bold=True)
    text_width = width - margin * 2

    def centered_lines(lines: list[str], face, y: int, fill) -> int:
        for line in lines:
            if not line:
                y += 26
                continue
            box = draw.textbbox((0, 0), line, font=face)
            draw.text(((width - (box[2] - box[0])) // 2, y), line, font=face, fill=fill)
            y += int((box[3] - box[1]) * 1.45)
        return y

    paragraphs = [part.strip() for part in synopsis.split("\n\n") if part.strip()]
    y = 72
    if paragraphs:
        lead_parts = re.split(r"(?<=[.!?])\s+", paragraphs.pop(0), maxsplit=1)
        lead = lead_parts[0]
        remainder = lead_parts[1] if len(lead_parts) > 1 else ""
        y = centered_lines(wrap(draw, lead, lead_face, text_width), lead_face, y, (*accent,)) + 26
        if remainder:
            y = centered_lines(wrap(draw, remainder, body, text_width), body, y, (244, 238, 220)) + 34

    for paragraph in paragraphs:
        face = closing if paragraph.startswith("Welcome, Crawler") else body
        y = centered_lines(wrap(draw, paragraph, face, text_width), face, y, (244, 238, 220)) + 34
    draw.rectangle((margin, height - 75, width - margin, height - 72), fill=accent)
    image.save(destination, quality=95)


def draw_spine(title: str, author: str, colors: tuple, destination: Path) -> None:
    # Horizontal side-cover concept: title on the left, separator icon in the
    # middle, author on the right. It can later be rotated or UV-mapped in 3D.
    width, height = 1200, 360
    base, accent = colors
    image = Image.new("RGB", (width, height), accent)
    draw = ImageDraw.Draw(image)
    draw.rectangle((18, 18, width - 18, height - 18), outline=(244, 197, 66), width=5)
    for x in range(-height, width, 48):
        draw.line((x, 25, x + height, height - 25), fill=tuple(min(255, c + 45) for c in accent), width=4)
    title_face = font(54, bold=True)
    author_face = font(48, bold=True)
    text_color = (35, 20, 35) if sum(accent) > 420 else (244, 197, 66)
    title_words = title.upper().split()
    author_words = author.upper().split()
    title_mid = max(1, len(title_words) // 2)
    author_mid = max(1, len(author_words) // 2)
    title_rows = (" ".join(title_words[:title_mid]), " ".join(title_words[title_mid:]))
    author_rows = (" ".join(author_words[:author_mid]), " ".join(author_words[author_mid:]))
    draw.text((300, 125), title_rows[0], font=title_face, fill=text_color, anchor="mm")
    draw.text((300, 245), title_rows[1], font=title_face, fill=text_color, anchor="mm")
    draw.text((600, 180), "•", font=font(60, bold=True), fill=(15, 15, 18), anchor="mm")
    draw.text((900, 125), author_rows[0], font=author_face, fill=text_color, anchor="mm")
    draw.text((900, 245), author_rows[1], font=author_face, fill=text_color, anchor="mm")
    image.save(destination, quality=95)


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--cover-url", default=DEFAULT_COVER_URL)
    parser.add_argument("--title", default=DEFAULT_TITLE)
    parser.add_argument("--author", default=DEFAULT_AUTHOR)
    parser.add_argument("--synopsis", default=DEFAULT_SYNOPSIS)
    parser.add_argument("--output-dir", default="dungeon-crawler-carl-generated")
    args = parser.parse_args()

    output = Path(args.output_dir)
    output.mkdir(parents=True, exist_ok=True)
    cover_path = output / "front-cover.jpg"
    download(args.cover_url, cover_path)
    cover = Image.open(cover_path)
    colors = palette(cover)
    draw_spine(args.title, args.author, colors, output / "spine.png")
    draw_back(args.title, args.author, args.synopsis, colors, output / "back-cover.png")
    print(f"Generated: {output / 'front-cover.jpg'}")
    print(f"Generated: {output / 'spine.png'}")
    print(f"Generated: {output / 'back-cover.png'}")


if __name__ == "__main__":
    main()
