/* data.js — shared helpers. Loaded before page scripts.
   Every page lives at the repo root, so these relative paths resolve the same
   way on a user page (user.github.io) and a project page
   (user.github.io/repo/). Do NOT switch these to leading-slash paths.

   Books and volumes
     assets/data/books.json lists every book (published or coming) and each
     book's volumes as chapter ranges. EROE.load(book) loads one book's
     chapter list and tags every chapter with its volume number (c.volume).
     Book 1 is the default, so EROE.load() with no argument works as before,
     and Book 1 links carry no book parameter (old links keep working). */

window.EROE = (function () {
  const BOOKS_URL = "assets/data/books.json";
  const DATA_URL = "assets/data/chapters.json";
  const CH_DIR = "chapters/";

  // Used only if books.json can't be fetched: Book 1, no volumes.
  const FALLBACK_BOOKS = [
    {
      n: 1,
      label: "Book One",
      numeral: "I",
      status: "published",
      data: DATA_URL,
      dir: CH_DIR,
      volumes: [],
    },
  ];

  let _books = null;
  const _cache = new Map();

  async function getJson(url) {
    const res = await fetch(url, { cache: "no-cache" });
    if (!res.ok) throw new Error("Could not load " + url + " (" + res.status + ")");
    return res.json();
  }

  async function loadBooks() {
    if (_books) return _books;
    try {
      const json = await getJson(BOOKS_URL);
      const list = (json.books || []).filter((b) => b && b.n != null);
      _books = list.length ? list.sort((a, b) => a.n - b.n) : FALLBACK_BOOKS;
    } catch (e) {
      _books = FALLBACK_BOOKS;
    }
    return _books;
  }

  function isPublished(book) {
    return !!book && book.status === "published";
  }

  // The book a page should show: the URL's ?book=N if it is published,
  // else the first published book.
  function pickBook(books, n) {
    const want = parseInt(n, 10);
    const hit = books.find((b) => b.n === want && isPublished(b));
    return hit || books.find(isPublished) || books[0];
  }

  // Volume for a chapter: a per-row "volume" field wins, then the ranges.
  function volumeFor(book, ch) {
    const vols = book.volumes || [];
    if (ch.volume != null) return vols.find((v) => v.n === ch.volume) || null;
    return vols.find((v) => ch.n >= v.from && ch.n <= v.to) || null;
  }

  async function load(bookN) {
    const books = await loadBooks();
    const book = pickBook(books, bookN == null ? 1 : bookN);
    if (_cache.has(book.n)) return _cache.get(book.n);

    const json = await getJson(book.data || DATA_URL);
    // Normalise: sort by n ascending, keep only well-formed rows.
    const chapters = (json.chapters || [])
      .filter((c) => c && c.n != null && c.slug && c.title)
      .sort((a, b) => a.n - b.n)
      .map((c) => {
        const v = volumeFor(book, c);
        return Object.assign({}, c, {
          volume: v ? v.n : null,
          _dir: book.dir || CH_DIR,
          _book: book.n,
        });
      });

    // Chapter counts and real first/last chapter per volume.
    const volumes = (book.volumes || []).map((v) => {
      const inVol = chapters.filter((c) => c.volume === v.n);
      return Object.assign({}, v, {
        count: inVol.length,
        first: inVol.length ? inVol[0].n : v.from,
        last: inVol.length ? inVol[inVol.length - 1].n : v.to,
      });
    });

    const out = { meta: json, chapters, book, books, volumes };
    _cache.set(book.n, out);
    return out;
  }

  function fmtDate(iso) {
    if (!iso) return "";
    const d = new Date(iso + "T00:00:00");
    if (isNaN(d)) return iso;
    return d.toLocaleDateString("en-GB", {
      day: "numeric",
      month: "short",
      year: "numeric",
    });
  }

  // "&book=N" for any book but Book 1, so Book 1 URLs stay as they were.
  function bookParam(book) {
    const n = parseInt(book, 10);
    return n && n !== 1 ? "&book=" + n : "";
  }

  // Link to the reader shell for a given chapter number.
  function readHref(n, book) {
    return "read.html?ch=" + encodeURIComponent(n) + bookParam(book);
  }
  // Direct path to the raw chapter file.
  function fileHref(slug, dir) {
    return (dir || CH_DIR) + slug + ".html";
  }
  // Same, from a loaded chapter row (knows its book's folder).
  function chapterFile(ch) {
    return fileHref(ch.slug, ch._dir);
  }

  return {
    load,
    loadBooks,
    isPublished,
    fmtDate,
    bookParam,
    readHref,
    fileHref,
    chapterFile,
    DATA_URL,
    CH_DIR,
  };
})();
