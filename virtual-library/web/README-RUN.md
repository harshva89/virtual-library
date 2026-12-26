# Run the Virtual Library

Needs Python 3.8+ (no pip packages) and Chrome. Three.js loads from cdn.jsdelivr.net, so be online.

From the project root (the folder containing `data/`, `scripts/`, and `web/`), run:

    python web\server.py --database data\library.db

Open http://localhost:8000. Use `--port 8080` if 8000 is taken. Restart after rebuilding the database.

## How books are placed
- Genre: the first subject (in stored order) that maps to a known genre; otherwise General Fiction.
  Edit `GENRE_RULES` in `catalog.py`.
- Author: the first listed author, sorted by surname, then title.
- Each genre starts a new cabinet. 40 cabinets make a hall; more books open more halls (press M).
- Spine width comes from the median edition page count (300 if unknown).

## Extending
- New map: add a module in `web/js/maps/`, register it in `maps/index.js`, open `/?map=your-id`.
- Cover / spine / back art: `web/js/surfaces.js`.
- Covers are fetched from Open Library when a book is opened and cached in `data/cover-cache/`.

## Not included
- Live Goodreads ratings (only a link). Ratings from your `ratings` table are shown if present.
