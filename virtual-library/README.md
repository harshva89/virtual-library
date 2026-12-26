# Virtual Library Book Surface Generator

Generates deterministic front-cover, back-cover, and side/spine textures for a book.

The generator uses the real front-cover image, samples its colors, and draws the back-cover copy and side-cover typography with Pillow. It does not require an LLM or an image-generation model.

## Run

```powershell
python generate_book_surfaces.py --output-dir generated
```

The default example is *Dungeon Crawler Carl*. For another book, provide `--cover-url`, `--title`, `--author`, and `--synopsis`.
