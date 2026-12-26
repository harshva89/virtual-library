# Virtual Library Book Surface Generator

Generates deterministic front-cover, back-cover, and side/spine textures for a book.

The generator uses the real front-cover image, samples its colors, and draws the back-cover copy and side-cover typography with Pillow. It does not require an LLM or an image-generation model.

## Build the local novel catalog

The catalog builder reads Open Library's local TSV/JSON dumps. It keeps English-language editions, including translations into English, and classifies fiction broadly across fantasy, science fiction, mystery, romance, horror, literary fiction, and related novel genres while excluding obvious non-novel categories.

Dry-run the classifier on the first 1,000 works:

```powershell
python scripts/build_catalog.py `
  --works-dump data/dumps/ol_dump_works_latest.txt.gz `
  --dry-run 1000 `
  --report data/dry-run-1000.json
```

To apply the strict English-edition check during the dry run, also pass `--editions-dump data/dumps/ol_dump_editions_latest.txt.gz`. The report contains every decision, score, matched terms, title, subjects, description, cover ID, and English-edition match. Full database construction requires `--editions-dump`.

## Run the browser MVP

From this directory:

```powershell
python web/server.py --port 8000
```

Open <http://localhost:8000>. The app uses the SQLite database when available and falls back to two sample books while the database is still being built. Missing back-cover and spine assets are represented by white/default surfaces; adding those files later will not require changing the app's data flow.

## Run

```powershell
python generate_book_surfaces.py --output-dir generated
```

The default example is *Dungeon Crawler Carl*. For another book, provide `--cover-url`, `--title`, `--author`, and `--synopsis`.
