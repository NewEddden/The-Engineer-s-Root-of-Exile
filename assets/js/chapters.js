/* chapters.js — table of contents: books, volumes, list, pagination, search.

   URL: chapters.html?book=1&vol=2&q=duke&page=3 (every part optional).

   Books   The shelf shows every book in assets/data/books.json. Published
           books switch the list; books marked "coming" are shown but can't
           be picked yet.
   Volumes The volume menu filters the list to one volume. With all volumes
           showing, a heading marks where each volume starts.
   Search  Matches chapter title (substring, case-insensitive) OR chapter
           number ("50", "ch 50", "chapter 50"), inside the chosen volume.
           Search filters first, then the result is paginated. */

(function () {
  const PER_PAGE = 10;

  const $ = (id) => document.getElementById(id);
  const listEl = $("toc-list");
  const pagerEl = $("pager");
  const countEl = $("toc-count");
  const inputEl = $("search-input");
  const clearEl = $("search-clear");
  const shelfEl = $("book-shelf");
  const volMenuEl = $("vol-menu");
  const volTriggerEl = $("vol-trigger");
  const volCurrentEl = $("vol-current");
  const volListEl = $("vol-list");
  const volBannerEl = $("vol-banner");
  const readAllEl = $("read-all");

  let BOOKS = [];
  let BOOK = null; // the book being shown (from books.json)
  let VOLUMES = []; // its volumes, with counts
  let ALL = []; // its chapters
  let filtered = [];
  let page = 1;
  let query = "";
  let vol = 0; // 0 = all volumes
  let loadToken = 0;

  // ---------------------------------------------------------------------------
  // URL
  // ---------------------------------------------------------------------------

  function readUrl() {
    const p = new URLSearchParams(location.search);
    query = (p.get("q") || "").trim();
    page = Math.max(1, parseInt(p.get("page") || "1", 10) || 1);
    vol = Math.max(0, parseInt(p.get("vol") || "0", 10) || 0);
    return parseInt(p.get("book") || "1", 10) || 1;
  }

  function writeUrl(replace) {
    const p = new URLSearchParams();
    if (BOOK && BOOK.n !== 1) p.set("book", BOOK.n);
    if (vol) p.set("vol", vol);
    if (query) p.set("q", query);
    if (page > 1) p.set("page", page);
    const qs = p.toString();
    const url = location.pathname + (qs ? "?" + qs : "");
    history[replace ? "replaceState" : "pushState"](null, "", url);
  }

  // ---------------------------------------------------------------------------
  // FILTERING
  // ---------------------------------------------------------------------------

  function matches(ch, q) {
    if (!q) return true;
    const needle = q.toLowerCase();
    if (ch.title.toLowerCase().includes(needle)) return true;
    // number match: pull digits out of the query and compare to n
    const digits = needle.replace(/[^0-9]/g, "");
    if (digits && String(ch.n) === digits) return true;
    // also allow partial number match so "5" surfaces 5, 15, 50...
    if (digits && String(ch.n).includes(digits)) return true;
    return false;
  }

  function currentVolume() {
    return VOLUMES.find((v) => v.n === vol) || null;
  }

  function applyFilter() {
    if (vol && !currentVolume()) vol = 0;
    filtered = ALL.filter(
      (ch) => (!vol || ch.volume === vol) && matches(ch, query),
    );
    const maxPage = Math.max(1, Math.ceil(filtered.length / PER_PAGE));
    if (page > maxPage) page = maxPage;
  }

  // ---------------------------------------------------------------------------
  // BOOK SHELF
  // ---------------------------------------------------------------------------

  function renderShelf() {
    shelfEl.innerHTML = "";
    BOOKS.forEach((b) => {
      const live = EROE.isPublished(b);
      const on = BOOK && b.n === BOOK.n;
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className =
        "book-tab" + (on ? " is-active" : "") + (live ? "" : " is-soon");
      btn.setAttribute("aria-pressed", String(on));
      if (!live) {
        btn.setAttribute("aria-disabled", "true");
        btn.title = (b.label || "Book " + b.n) + " is coming soon";
      }
      const state = live
        ? on && ALL.length
          ? ALL.length + " ch"
          : "Read"
        : "Soon";
      btn.innerHTML =
        '<span class="book-kicker">Book</span>' +
        '<span class="book-num">' +
        escapeHtml(b.numeral || String(b.n)) +
        "</span>" +
        '<span class="book-state">' +
        state +
        "</span>";
      btn.setAttribute(
        "aria-label",
        (b.label || "Book " + b.n) + (live ? "" : ", coming soon"),
      );
      btn.addEventListener("click", () => {
        if (!live || on) return;
        vol = 0;
        query = "";
        inputEl.value = "";
        page = 1;
        openBook(b.n, false);
      });
      shelfEl.appendChild(btn);
    });
  }

  // ---------------------------------------------------------------------------
  // VOLUME MENU
  // ---------------------------------------------------------------------------

  // The trigger already says "Volume", so its value is just "II · Four Baronies".
  function volLabel(v) {
    return (v.numeral || v.n) + " · " + v.title;
  }

  function rangeText(a, b) {
    return a === b ? "Chapter " + a : "Chapters " + a + "–" + b;
  }

  function renderVolMenu() {
    volMenuEl.hidden = VOLUMES.length === 0;
    if (!VOLUMES.length) return;

    const cur = currentVolume();
    volCurrentEl.textContent = cur ? volLabel(cur) : "All volumes";

    volListEl.innerHTML = "";
    const rows = [{ n: 0 }].concat(VOLUMES);
    rows.forEach((v) => {
      const li = document.createElement("li");
      li.setAttribute("role", "option");
      li.dataset.vol = v.n;
      li.tabIndex = -1;
      const on = v.n === vol;
      li.className = "vol-opt" + (on ? " is-active" : "");
      li.setAttribute("aria-selected", String(on));
      if (v.n === 0) {
        li.innerHTML =
          '<span class="vol-opt-num">All</span>' +
          '<span class="vol-opt-body">' +
          '<span class="vol-opt-title">All volumes</span>' +
          '<span class="vol-opt-meta">' +
          ALL.length +
          " chapters</span></span>";
      } else {
        li.innerHTML =
          '<span class="vol-opt-num">' +
          escapeHtml(v.numeral || String(v.n)) +
          "</span>" +
          '<span class="vol-opt-body">' +
          '<span class="vol-opt-title">' +
          escapeHtml(v.title) +
          "</span>" +
          '<span class="vol-opt-meta">' +
          rangeText(v.first, v.last) +
          " · " +
          v.count +
          (v.count === 1 ? " chapter" : " chapters") +
          "</span></span>";
      }
      li.addEventListener("click", () => chooseVolume(v.n));
      volListEl.appendChild(li);
    });
  }

  function openMenu() {
    volListEl.hidden = false;
    volMenuEl.classList.add("is-open");
    volTriggerEl.setAttribute("aria-expanded", "true");
    const active =
      volListEl.querySelector(".vol-opt.is-active") ||
      volListEl.querySelector(".vol-opt");
    if (active) active.focus({ preventScroll: true });
  }

  function closeMenu(focusTrigger) {
    if (volListEl.hidden) return;
    volListEl.hidden = true;
    volMenuEl.classList.remove("is-open");
    volTriggerEl.setAttribute("aria-expanded", "false");
    if (focusTrigger) volTriggerEl.focus({ preventScroll: true });
  }

  function chooseVolume(n) {
    closeMenu(true);
    if (n === vol) return;
    vol = n;
    page = 1;
    applyFilter();
    writeUrl(false);
    render();
  }

  volTriggerEl.addEventListener("click", () => {
    if (volListEl.hidden) openMenu();
    else closeMenu(false);
  });

  volListEl.addEventListener("keydown", (e) => {
    const opts = Array.from(volListEl.querySelectorAll(".vol-opt"));
    const i = opts.indexOf(document.activeElement);
    if (e.key === "ArrowDown") {
      e.preventDefault();
      opts[Math.min(opts.length - 1, i + 1)].focus();
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      opts[Math.max(0, i - 1)].focus();
    } else if (e.key === "Home") {
      e.preventDefault();
      opts[0].focus();
    } else if (e.key === "End") {
      e.preventDefault();
      opts[opts.length - 1].focus();
    } else if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      if (i >= 0) chooseVolume(parseInt(opts[i].dataset.vol, 10));
    } else if (e.key === "Escape" || e.key === "Tab") {
      closeMenu(e.key === "Escape");
    }
  });

  volTriggerEl.addEventListener("keydown", (e) => {
    if (e.key === "ArrowDown" && volListEl.hidden) {
      e.preventDefault();
      openMenu();
    }
  });

  document.addEventListener("click", (e) => {
    if (!volMenuEl.contains(e.target)) closeMenu(false);
  });

  // ---------------------------------------------------------------------------
  // LIST
  // ---------------------------------------------------------------------------

  function renderBanner() {
    const cur = currentVolume();
    volBannerEl.hidden = !cur;
    if (!cur) {
      volBannerEl.innerHTML = "";
      return;
    }
    volBannerEl.innerHTML =
      '<span class="vol-banner-kicker">' +
      escapeHtml(BOOK.label || "Book " + BOOK.n) +
      " · Volume " +
      escapeHtml(cur.numeral || String(cur.n)) +
      "</span>" +
      '<span class="vol-banner-title">' +
      escapeHtml(cur.title) +
      "</span>" +
      '<span class="vol-banner-meta">' +
      rangeText(cur.first, cur.last) +
      " · " +
      cur.count +
      (cur.count === 1 ? " chapter" : " chapters") +
      "</span>";
  }

  function volumeDivider(v) {
    const li = document.createElement("li");
    li.className = "toc-vol";
    li.setAttribute("role", "presentation");
    li.innerHTML =
      '<span class="toc-vol-num">Volume ' +
      escapeHtml(v.numeral || String(v.n)) +
      "</span>" +
      '<span class="toc-vol-title">' +
      escapeHtml(v.title) +
      "</span>";
    return li;
  }

  function render() {
    const total = filtered.length;
    const maxPage = Math.max(1, Math.ceil(total / PER_PAGE));
    const start = (page - 1) * PER_PAGE;
    const rows = filtered.slice(start, start + PER_PAGE);
    const cur = currentVolume();

    // count line
    if (query) {
      countEl.textContent =
        total +
        (total === 1 ? " chapter" : " chapters") +
        ' match "' +
        query +
        '"' +
        (cur ? " in " + cur.title : "") +
        ".";
    } else if (cur) {
      countEl.textContent =
        cur.count +
        (cur.count === 1 ? " chapter" : " chapters") +
        " in this volume. Page " +
        page +
        " of " +
        maxPage +
        ".";
    } else {
      countEl.textContent =
        ALL.length + " chapters posted. Page " + page + " of " + maxPage + ".";
    }

    renderShelf();
    renderVolMenu();
    renderBanner();

    // "Read all" follows the volume: one volume, or the whole book.
    readAllEl.href = cur
      ? "read.html?view=range&start=" +
        cur.first +
        "&end=" +
        cur.last +
        EROE.bookParam(BOOK.n)
      : "read.html?view=all" + EROE.bookParam(BOOK.n);
    readAllEl.textContent = cur
      ? "Read Volume " + (cur.numeral || cur.n) + " on one page"
      : "Read all on one page";

    // list
    listEl.innerHTML = "";
    if (rows.length === 0) {
      const li = document.createElement("li");
      li.innerHTML =
        '<div class="toc-empty">' +
        (ALL.length
          ? "No chapters match that search."
          : "No chapters posted yet.") +
        "</div>";
      listEl.appendChild(li);
    } else {
      for (const ch of rows) {
        // Mark where a volume begins (only in the unfiltered, all-volumes list).
        if (!cur && !query && ch.volume) {
          const v = VOLUMES.find((x) => x.n === ch.volume);
          if (v && v.first === ch.n) listEl.appendChild(volumeDivider(v));
        }
        const li = document.createElement("li");
        const a = document.createElement("a");
        a.href = EROE.readHref(ch.n, BOOK.n);
        a.innerHTML =
          '<span class="num">Chapter ' +
          ch.n +
          "</span>" +
          '<span class="ttl">' +
          escapeHtml(ch.title) +
          "</span>" +
          '<span class="meta">' +
          EROE.fmtDate(ch.date) +
          (ch.minutes ? " &middot; " + ch.minutes + " min read" : "") +
          "</span>";
        li.appendChild(a);
        listEl.appendChild(li);
      }
    }

    renderPager(maxPage);
    clearEl.classList.toggle("show", !!query);
  }

  function renderPager(maxPage) {
    pagerEl.innerHTML = "";
    if (maxPage <= 1) return;

    const newer = document.createElement("button");
    newer.textContent = "← Newer";
    newer.disabled = page <= 1;
    newer.onclick = () => go(page - 1);
    pagerEl.appendChild(newer);

    for (let i = 1; i <= maxPage; i++) {
      const b = document.createElement("button");
      b.className = "page-num" + (i === page ? " active" : "");
      b.textContent = i;
      b.onclick = () => go(i);
      pagerEl.appendChild(b);
    }

    const older = document.createElement("button");
    older.textContent = "Older →";
    older.disabled = page >= maxPage;
    older.onclick = () => go(page + 1);
    pagerEl.appendChild(older);
  }

  function go(p) {
    page = p;
    writeUrl(false);
    render();
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function onSearch(v) {
    query = v.trim();
    page = 1;
    applyFilter();
    writeUrl(true);
    render();
  }

  function escapeHtml(s) {
    return String(s).replace(
      /[&<>"']/g,
      (c) =>
        ({
          "&": "&amp;",
          "<": "&lt;",
          ">": "&gt;",
          '"': "&quot;",
          "'": "&#39;",
        })[c],
    );
  }

  // ---------------------------------------------------------------------------
  // LOADING
  // ---------------------------------------------------------------------------

  function showLoadError(err) {
    countEl.textContent = "";
    listEl.innerHTML =
      '<li><div class="toc-empty">' +
      escapeHtml(err.message) +
      "<br>If you opened this file directly, run it over a local server " +
      "(chapters load via fetch, which the file:// protocol blocks).</div></li>";
  }

  function openBook(n, replaceUrl) {
    const token = ++loadToken;
    return EROE.load(n)
      .then((data) => {
        if (token !== loadToken) return;
        BOOKS = data.books;
        BOOK = data.book;
        VOLUMES = data.volumes;
        ALL = data.chapters;
        applyFilter();
        writeUrl(replaceUrl);
        render();
      })
      .catch((err) => {
        if (token === loadToken) showLoadError(err);
      });
  }

  // wire up
  let t;
  inputEl.addEventListener("input", (e) => {
    clearTimeout(t);
    const v = e.target.value;
    t = setTimeout(() => onSearch(v), 120);
  });
  clearEl.addEventListener("click", () => {
    inputEl.value = "";
    onSearch("");
    inputEl.focus();
  });
  window.addEventListener("popstate", () => {
    const bookN = readUrl();
    inputEl.value = query;
    closeMenu(false);
    if (BOOK && bookN === BOOK.n) {
      applyFilter();
      render();
    } else {
      openBook(bookN, true);
    }
  });

  const startBook = readUrl();
  inputEl.value = query;
  openBook(startBook, true);
})();
