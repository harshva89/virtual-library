# Virtual Library

A data-driven, first-person virtual library that runs in Chrome. The library is intended to feel like a small exploration game: the visitor walks through rows, discovers real books, searches the catalog, and inspects a selected book.

## Product requirements

The application should provide:

- A first-person character view with walking and looking around.
- Multiple replaceable library maps. Each map should be a separate design/layout module so new themes and locations can be added without rewriting the catalog or interaction logic.
- Realistic library interiors: shelves, tightly packed books, aisles, lighting, furniture, architectural details, and books that read as physical objects rather than flat cards.
- Books standing vertically, side-by-side, with their spines facing the aisle. Spine width should be derived from page count when available, with a sensible fallback when it is not.
- A real front cover when available, plus future generated or supplied spine and back-cover assets.
- Selecting a book should pull it from the shelf and show its full front cover, with the ability to flip it and inspect the back and spine.
- Book metadata such as title, author, synopsis, subjects/genres, publication information, page count, cover, and ratings when available.
- Search by title, author, genre, or subject.
- Search results should provide directions to the correct shelf. The destination shelf and book should be highlighted in the 3D map.
- The catalog, shelf layout, map design, and book-surface assets should remain independently replaceable and extensible.
- Goodreads ratings are optional and should be fetched live when a selected book is opened, rather than blocking the bulk catalog build.

Maps are chosen on the start screen (or preselected with `/?map=id`):

| id | Map | Design |
| --- | --- | --- |
| `base` | Base | The Grand Reading Hall: oak cases, barrel vault, long tables |
| `ribbon` | Ribbon Hall | Timber ribs, lit shelves, blue seats and a fountain (after Vennesla Library) |
| `timber` | Timber Library | Normal-height warm-wood library with downlights |
| `oldtown` | Old Town Books | Dark-wood bookshop with gallery, bulbs and a table per genre |
| `corner` | Corner Bookshop | Bright bookshop with garlands, court floor and a table per genre |

Every map holds the same 40 shelf faces per hall. In the bookshops, the covers on the genre tables can be picked up like shelved books.

## Data source and catalog policy

The bulk catalog is built locally from Open Library dumps:

- Works dump: titles, descriptions/synopses, subjects, publication information, author keys, and cover IDs.
- Editions dump: English-edition matching, ISBNs, publishers, publication dates, page counts, formats, and edition cover IDs.

The catalog keeps English novels, including works translated into English. It broadly includes fiction such as fantasy, science fiction, mystery, romance, horror, literary fiction, and related novel genres, while excluding obvious non-novel categories such as cooking, academic textbooks, manuals, and reference material.

The source dumps and generated database are local build inputs and are ignored by Git.

### Import author names

The works dump stores author references. First backfill the missing work-to-author links if the catalog was built before the nested-author parser fix:

```powershell
python scripts\backfill_work_authors.py `
  --works-dump data\dumps\ol_dump_works_latest.txt.gz `
  --database data\library.db
```

Then download the authors dump and populate display names:

```powershell
Invoke-WebRequest `
  -Uri https://openlibrary.org/data/ol_dump_authors_latest.txt.gz `
  -OutFile data\dumps\ol_dump_authors_latest.txt.gz

python scripts\import_authors.py `
  --authors-dump data\dumps\ol_dump_authors_latest.txt.gz `
  --database data\library.db
```

The importer scans the authors dump but writes only authors referenced by `work_authors`. Restart the browser server afterward so its in-memory catalog reloads the names.

## SQLite schema

`data/library.db` uses SQLite WAL mode. The schema created by `scripts/build_catalog.py` is:

```sql
CREATE TABLE works (
    work_key TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    description TEXT,
    first_publish_year INTEGER,
    cover_id INTEGER,
    front_cover_url TEXT,
    classification_score INTEGER NOT NULL,
    classification_reason TEXT NOT NULL
);

CREATE TABLE editions (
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

CREATE TABLE authors (
    author_key TEXT PRIMARY KEY,
    name TEXT
);

CREATE TABLE work_authors (
    work_key TEXT NOT NULL,
    author_key TEXT NOT NULL,
    PRIMARY KEY(work_key, author_key)
);

CREATE TABLE work_subjects (
    work_key TEXT NOT NULL,
    subject TEXT NOT NULL,
    PRIMARY KEY(work_key, subject)
);

CREATE TABLE ratings (
    work_key TEXT PRIMARY KEY,
    average_rating REAL,
    ratings_count INTEGER
);

CREATE VIRTUAL TABLE books_fts USING fts5(
    work_key UNINDEXED,
    title,
    description,
    subjects,
    authors
);
```

The schema already has `ratings` for a future ratings import. Goodreads data is not included in the Open Library bulk dumps, so Goodreads lookup is planned as a live selected-book feature. The derived `data/app.db` is built separately and contains the curated shelf list plus a whole-catalog FTS5 search index.

## What `build_catalog.py` does

The builder streams compressed JSON-lines dumps instead of loading them into memory:

1. Reads each work from the works dump.
2. Normalizes title, description, subjects, author references, publication information, and cover ID.
3. Classifies likely English novels using positive fiction/genre signals and exclusions for non-novel material.
4. Inserts accepted works, author links, and subject links into SQLite.
5. Scans the editions dump for English editions linked to accepted works.
6. Stores ISBNs, publisher, date, page count, physical format, language, and edition cover ID.
7. Removes accepted works that have no matching English edition.
8. Commits the catalog and creates the edition lookup index.

The full build uses a large transaction, so `library.db` can remain apparently empty while the script is still scanning the works dump. During that period, pending writes are held in `library.db-wal`.

### Dry run

Classify the first 1,000 works without writing the catalog:

```powershell
python scripts\build_catalog.py `
  --works-dump data\dumps\ol_dump_works_latest.txt.gz `
  --editions-dump data\dumps\ol_dump_editions_latest.txt.gz `
  --dry-run 1000 `
  --report data\dry-run-1000-english.json
```

### Full build

```powershell
python scripts\build_catalog.py `
  --works-dump data\dumps\ol_dump_works_latest.txt.gz `
  --editions-dump data\dumps\ol_dump_editions_latest.txt.gz `
  --database data\library.db *> data\full-build-console.txt
```

## Browser server

The server should be a thin local API/static-file layer for the virtual library, not the library experience itself. It should:

- Serve the Chrome client and map assets.
- Query the catalog/database for books and metadata.
- Support search across title, author, genre/subject, and synopsis.
- Return shelf/map coordinates or a stable shelf assignment so the client can show directions and highlight the destination.
- Return front-cover URLs and optional local spine/back-cover assets.
- Leave missing generated surfaces empty/default until the local surface-generation pipeline populates them.
- Allow live Goodreads lookup only when a visitor selects a book.

Start the local server from this directory:

```powershell
python web\server.py --port 8000
```

Open <http://localhost:8000> in Chrome.

## Reproducible data setup and performance mock

`data/library.db` is the large, read-only Open Library source catalog. `data/app.db` is the derived database used by the web server: it contains the curated shelf list in `library_books` and the whole-catalog FTS5 index in `search`.

Do not run the setup script while the server is using the database you are replacing. Stop the server first with `Ctrl+C`.

### Rebuild the full app database with ranking dumps

The setup script downloads and overwrites these two files:

- `data/dumps/ol_dump_ratings_latest.txt.gz`
- `data/dumps/ol_dump_reading-log_latest.txt.gz`

It then rebuilds `data/app.db` from `data/library.db`. `library.db` is never modified.

```powershell
python scripts\setup_data.py --mode full
```

This is a long-running operation. The downloads are large, and the app-database build scans the source catalog, relationship tables, ratings, and reading-log data before printing the shortlist and per-genre review list. Existing dump files are intentionally overwritten.

Start the rebuilt catalog with both database paths explicit:

```powershell
python web\server.py `
  --database data\library.db `
  --app-db data\app.db `
  --port 8000
```

### Create a 12,000-copy mock database

This creates two separate ignored files:

- `data/mock_library.db`: a source-style database
- `data/mock_app.db`: the shelf and FTS database

The default mock clones `White Fang` (`/works/OL74504W`) 12,000 times using unique synthetic work keys. The title, author, synopsis, subjects, editions, and cover metadata are otherwise the same. It does not change `library.db` or `app.db`, and it does not generate 12,000 image files.

```powershell
python scripts\setup_data.py `
  --mode mock `
  --database data\library.db `
  --mock-count 12000
```

Run the server against the mock databases on a separate port:

```powershell
python web\server.py `
  --database data\mock_library.db `
  --app-db data\mock_app.db `
  --covers-dir data\mock-covers `
  --port 8001
```

Open <http://localhost:8001> to test catalog startup, shelf packing, search, and interaction with 12,000 repeated book records. The mock build itself takes time because it writes 12,000 source records, editions, relationships, and FTS rows. Every mock book uses the one shared sample asset set in `data/mock-covers/_sample/` for front, spine, and back rendering; the JPGs are not duplicated 12,000 times.

To use another real source work as the repeated mock book:

```powershell
python scripts\setup_data.py `
  --mode mock `
  --mock-key /works/OL1088770W `
  --mock-count 12000
```

## Book covers

`scripts/generate_covers.py` creates cover-derived `front.jpg`, `spine.jpg`, `back.jpg`, and `meta.json` files under `data/covers/<OLID>/`. It replaces the previous surface generator and can use optional OCR for title/author colour detection.

Build the curated shortlist and fast search database first:

```powershell
python scripts\build_app_db.py
```

Then generate a review batch:

```powershell
pip install pillow numpy easyocr
python scripts\generate_covers.py --app-db data\app.db --limit 50 --download --contact you@example.com
```

```powershell
python scripts\generate_covers.py --app-db data\app.db --download --contact you@example.com
```

