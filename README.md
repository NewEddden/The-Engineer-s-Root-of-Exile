# The Engineer's Root of Exile

Static site for the novel. Hosts on GitHub Pages as-is.

## Structure

```
engineers-root-of-exile-main/
├── index.html
├── chapters.html
├── read.html
├── characters.html
├── magic.html
├── world.html
├── glossary.html
├── about.html
├── chapters/
│      ├── Chapter-1.html
│      ├── Chapter-2.html
│      └── Chapter-....html
└── assets/
    ├── css/
    │   └── style.css
    ├── js/
    │   ├── data.js      shared loader/helpers
    │   ├── chapters.js  TOC page
    │   └── reader.js    reader page
    ├── data/
    │   ├── chapters.json  <-- Book 1's chapter list (every page reads it)
    │   └── books.json     <-- the shelf: Books 1-4, status, volumes
    └── images/
```

## Books and volumes

`assets/data/books.json` lists Books 1-4. The Chapters page shows all four;
only books with `"status": "published"` can be opened. Book 1's six volumes
are chapter ranges there, and the Chapters page and the reader's chapter
dropdown group chapters by them. Chapter numbers never change.

To publish another book:

1. Put its chapter list at the book's `data` path (for Book 2,
   `assets/data/book-2.json`, same shape as `chapters.json`).
2. Put its chapter files in the book's `dir` (for Book 2, `chapters/book-2/`).
3. Add its volumes, if any, and set `"status": "published"`.

Book 2+ links carry `&book=N` (`read.html?ch=5&book=2`). Book 1 links carry
nothing, so every old link still works.
