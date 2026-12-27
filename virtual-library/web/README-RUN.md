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
- New map: add a module in `web/js/maps/` (copy `base.js`, reuse the parts in `common.js`) and add it to
  the list in `maps/index.js`. It then appears in the map chooser on the start screen; `/?map=your-id` preselects it.
- Cover / spine / back art: `web/js/surfaces.js`.
- Books with local JPGs use them. Only books without a front JPG fetch a cover from Open Library
  (cached in `data/cover-cache/`).
- Shelves show generated spines from a distance and switch to the spine JPGs when you walk up (`js/books.js`).

## Not included
- Live Goodreads ratings (only a link). Ratings from your `ratings` table are shown if present.
