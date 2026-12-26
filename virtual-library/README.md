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

The current first map is the **Grand Reading Hall**. It is a visual starting point; the map system is intended to support additional designs later.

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

The schema already has `ratings` for a future ratings import. Goodreads data is not included in the Open Library bulk dumps, so Goodreads lookup is planned as a live selected-book feature. Generated `back_cover_path` and `spine_path` fields are also planned for the catalog/API layer when those surfaces are populated.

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

## Book surfaces

`generate_book_surfaces.py` creates deterministic back-cover and spine textures for one book from a real front cover, title, author, and synopsis using Pillow. It does not require an LLM or image-generation service.

After the full catalog build finishes, generate surfaces for the entire catalog with the resumable batch runner:

```powershell
python scripts\generate_catalog_surfaces.py `
  --database data\library.db `
  --output-dir data\book-surfaces `
  --report data\surface-build-report.json
```

The runner downloads each available Open Library front cover, generates `spine.png` and `back-cover.png`, stores their relative paths in the separate `book_surfaces` table, commits after every book, and skips already completed books on later runs. Books without a front-cover URL are recorded as skipped in the report.

Example:

```powershell
python generate_book_surfaces.py --output-dir generated
```

