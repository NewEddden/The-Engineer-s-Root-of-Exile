/* tts-webspeech.js - free read-aloud for the Listen tab.

   Uses the browser's built-in speech (the Web Speech API). The voices come
   from the reader's own device, so there is no server, no API key, no cost
   and no usage limit. Voice choice and quality depend on the device:
   Windows shows Microsoft voices, Chrome adds Google voices, iPhone and Mac
   show Apple voices.

   How it reads
     The chapter is read one paragraph at a time. The paragraph being read is
     highlighted and the page scrolls to keep it in view, then moves on to the
     next one. Long paragraphs are sent to the voice in sentence-sized pieces,
     because Chrome's Google voices stop dead partway through long passages.
     While listening, tap any word to read on from there. The spot you
     stopped at is remembered per chapter (or range), so a reload picks up
     where you left off.

   Time and the seek bar are estimates. Speech engines don't report a length,
   so it is worked out from the text and corrected as the voice reads.

   Plugs into reader.js through EROE.registerTTS (see TTS ADAPTER there). */

(function () {
  const synth = window.speechSynthesis;
  if (!synth || typeof window.SpeechSynthesisUtterance === "undefined") return;

  const BLOCKS = "h1,h2,h3,h4,h5,h6,p,li,blockquote,pre,figcaption,td,th";
  const PIECE_MAX = 220; // characters per utterance (Chrome cut-off guard)
  const FOLLOW_PAUSE_MS = 5000; // after the reader scrolls by hand

  // ---------------------------------------------------------------------------
  // VOICES
  // ---------------------------------------------------------------------------

  let voiceCache = [];

  // Apple's joke voices (robots, bells, whispering). Useless for a novel.
  const NOVELTY = new Set(
    [
      "Albert", "Bad News", "Bahh", "Bells", "Boing", "Bubbles", "Cellos",
      "Deranged", "Good News", "Hysterical", "Jester", "Organ", "Pipe Organ",
      "Superstar", "Trinoids", "Whisper", "Wobble", "Zarvox", "Bruce",
      "Fred", "Junior", "Ralph", "Kathy", "Agnes", "Victoria", "Princess",
    ].map((n) => n.toLowerCase()),
  );
  const isNovelty = (v) =>
    NOVELTY.has((v.name || "").toLowerCase()) ||
    /speech\.synthesis\.voice\./i.test(v.voiceURI || "");

  // Better-sounding voices first when the device names no default.
  const PREFERRED = [
    "google uk english female", "microsoft sonia", "microsoft libby",
    "serena", "kate", "stephanie", "martha", "daniel", "arthur",
    "samantha", "ava", "allison", "karen", "moira", "tessa",
    "google us english", "microsoft aria", "microsoft jenny", "microsoft zira",
  ];
  const rank = (v) => {
    const n = (v.name || "").toLowerCase();
    const i = PREFERRED.findIndex((p) => n.startsWith(p));
    return i === -1 ? PREFERRED.length : i;
  };
  const quality = (v) => {
    const s = (v.voiceURI || "") + " " + (v.name || "");
    if (/premium/i.test(s)) return 2;
    if (/enhanced/i.test(s)) return 1;
    return 0;
  };

  function readVoices() {
    const all = synth.getVoices() || [];
    // The book is in English; other-language voices read it badly.
    const en = all.filter((v) => /^en([-_]|$)/i.test(v.lang || ""));
    let list = (en.length ? en : all).filter((v) => !isNovelty(v));
    if (!list.length) list = en.length ? en : all;
    list = list.slice();
    // Device default first, then known good voices (higher quality first),
    // then the rest by name.
    list.sort(
      (a, b) =>
        (b.default ? 1 : 0) - (a.default ? 1 : 0) ||
        rank(a) - rank(b) ||
        quality(b) - quality(a) ||
        a.name.localeCompare(b.name),
    );
    voiceCache = list;
    return list;
  }

  function voiceLabel(v) {
    const q = quality(v);
    // iPhones list some voices twice (basic and Enhanced/Premium download).
    const tag = q === 2 ? " Premium" : q === 1 ? " Enhanced" : "";
    const name = /enhanced|premium/i.test(v.name) ? v.name : v.name + tag;
    return name + (v.lang ? " (" + v.lang + ")" : "");
  }

  // Voices often arrive a moment after page load (Chrome loads them lazily).
  function waitForVoices() {
    return new Promise((resolve) => {
      if (readVoices().length) return resolve(voiceCache);
      let done = false;
      const finish = () => {
        if (done) return;
        done = true;
        resolve(readVoices());
      };
      if ("onvoiceschanged" in synth) {
        synth.addEventListener("voiceschanged", finish, { once: true });
      }
      setTimeout(finish, 2000);
    });
  }

  function findVoice(id) {
    if (!id) return null;
    return (
      voiceCache.find((v) => v.voiceURI === id) ||
      (synth.getVoices() || []).find((v) => v.voiceURI === id) ||
      null
    );
  }

  // ---------------------------------------------------------------------------
  // TEXT -> PIECES
  // ---------------------------------------------------------------------------

  const clean = (s) => (s || "").replace(/\s+/g, " ").trim();

  // The innermost text blocks of the chapter, in reading order.
  function findBlocks(root) {
    const found = Array.from(root.querySelectorAll(BLOCKS)).filter(
      (el) => !el.querySelector(BLOCKS) && clean(el.textContent),
    );
    return found.length ? found : [root];
  }

  // Split a sentence that is still too long at commas, then at word gaps.
  function splitLong(s) {
    if (s.length <= PIECE_MAX) return [s];
    const out = [];
    let cur = "";
    const parts = s.split(/(?<=[,;:–—])\s+/);
    for (const part of parts) {
      if (part.length > PIECE_MAX) {
        if (cur) out.push(cur), (cur = "");
        let line = "";
        for (const w of part.split(" ")) {
          if (line && (line + " " + w).length > PIECE_MAX) {
            out.push(line);
            line = w;
          } else line = line ? line + " " + w : w;
        }
        if (line) out.push(line);
      } else if (cur && (cur + " " + part).length > PIECE_MAX) {
        out.push(cur);
        cur = part;
      } else cur = cur ? cur + " " + part : part;
    }
    if (cur) out.push(cur);
    return out;
  }

  // One paragraph -> sentence-sized pieces, packed up to PIECE_MAX.
  function splitParagraph(text) {
    const sentences =
      text.match(/[^.!?…]+(?:[.!?…]+["'”’)\]]*|$)\s*/g) ||
      [text];
    const out = [];
    let cur = "";
    for (let s of sentences) {
      s = s.trim();
      if (!s) continue;
      if (s.length > PIECE_MAX) {
        if (cur) out.push(cur), (cur = "");
        out.push(...splitLong(s));
      } else if (cur && (cur + " " + s).length > PIECE_MAX) {
        out.push(cur);
        cur = s;
      } else cur = cur ? cur + " " + s : s;
    }
    if (cur) out.push(cur);
    return out;
  }

  // ---------------------------------------------------------------------------
  // ENGINE
  // ---------------------------------------------------------------------------

  let opts = null; // from reader.js load()
  let root = null;
  let blocks = [];
  let pieces = []; // { text, el, start, len }
  let totalChars = 0;
  let idx = 0; // piece being read (or next to read)
  let startAt = 0; // characters into pieces[idx] to start from (tapped word)
  let key = ""; // which chapter/range, for remembering the spot
  let playing = false;
  let rate = 1;
  let volume = 0.8;
  let voiceId = "";
  let gen = 0; // bumps on every stop, so stale callbacks are ignored
  let current = null; // live utterance (held so Chrome can't garbage-collect it)
  let pieceStart = 0; // ms when the current piece began
  let ticker = null;
  let watchdog = null;
  let lastEl = null;
  let lastUserScroll = 0;
  let everStarted = false; // speech has worked at least once on this page

  // Characters per second at rate 1. Starts at a typical narration pace
  // and is corrected from what the voice actually does.
  let cps = 14;
  let cpsSamples = 0;

  const duration = () => totalChars / (cps * rate);
  const timeAt = (chars) => chars / (cps * rate);

  function reportTime() {
    if (!opts || !pieces.length) return;
    let chars = idx < pieces.length ? pieces[idx].start + startAt : totalChars;
    if (playing && current && idx < pieces.length) {
      const spoken = ((Date.now() - pieceStart) / 1000) * cps * rate;
      chars += Math.min(spoken, pieces[idx].len - startAt);
    }
    opts.onTime(timeAt(chars), duration());
  }

  function learnPace(len, ms) {
    if (ms < 400 || len < 20) return;
    const measured = len / ((ms / 1000) * rate);
    if (measured < 4 || measured > 40) return; // nonsense, ignore
    cpsSamples = Math.min(cpsSamples + 1, 20);
    cps += (measured - cps) / cpsSamples;
  }

  // ---- highlight + follow scroll ----

  function highlight(el) {
    if (el === lastEl) return;
    if (lastEl) lastEl.classList.remove("is-current");
    lastEl = el;
    if (!el) return;
    el.classList.add("is-current");
    if (opts && opts.onBlock) opts.onBlock(el);
    follow(el);
  }

  function follow(el) {
    if (Date.now() - lastUserScroll < FOLLOW_PAUSE_MS) return;
    if (el === root) return;
    const r = el.getBoundingClientRect();
    const vh = window.innerHeight || document.documentElement.clientHeight;
    // Leave it alone while it sits comfortably on screen.
    if (r.top >= vh * 0.12 && r.bottom <= vh * 0.78) return;
    const reduce =
      window.matchMedia &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    window.scrollTo({
      top: Math.max(0, window.scrollY + r.top - vh * 0.28),
      behavior: reduce ? "auto" : "smooth",
    });
  }

  const markUserScroll = () => (lastUserScroll = Date.now());
  window.addEventListener("wheel", markUserScroll, { passive: true });
  window.addEventListener("touchmove", markUserScroll, { passive: true });
  window.addEventListener("keydown", (e) => {
    if (
      ["ArrowUp", "ArrowDown", "PageUp", "PageDown", "Home", "End", " "].includes(
        e.key,
      )
    )
      markUserScroll();
  });

  // ---- keep the phone screen on while listening ----
  // Most phones stop speech when the screen locks.

  let wakeLock = null;
  async function holdScreen() {
    if (!("wakeLock" in navigator) || wakeLock) return;
    try {
      wakeLock = await navigator.wakeLock.request("screen");
      wakeLock.addEventListener("release", () => (wakeLock = null));
    } catch (e) {
      /* not allowed here, fine */
    }
  }
  function releaseScreen() {
    if (wakeLock) wakeLock.release().catch(() => {});
    wakeLock = null;
  }
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible" && playing) holdScreen();
  });

  // ---- remembering the spot ----

  const POS_KEY = "eroe.listenPos";
  function readPositions() {
    try {
      return JSON.parse(localStorage.getItem(POS_KEY)) || {};
    } catch (e) {
      return {};
    }
  }
  function writePositions(all) {
    try {
      // Keep the 40 most recent.
      const keep = Object.entries(all)
        .sort((a, b) => b[1].t - a[1].t)
        .slice(0, 40);
      localStorage.setItem(POS_KEY, JSON.stringify(Object.fromEntries(keep)));
    } catch (e) {
      /* storage blocked, fine */
    }
  }
  function savePosition() {
    if (!key) return;
    const all = readPositions();
    all[key] = { i: idx, n: pieces.length, t: Date.now() };
    writePositions(all);
  }
  function clearPosition() {
    if (!key) return;
    const all = readPositions();
    delete all[key];
    writePositions(all);
  }

  // ---- speaking ----

  function stopSpeech() {
    gen++;
    current = null;
    clearInterval(ticker);
    clearInterval(watchdog);
    ticker = watchdog = null;
    if (synth.speaking || synth.pending) synth.cancel();
  }

  function speakCurrent() {
    if (!playing) return;
    if (idx >= pieces.length) return finish();

    const myGen = ++gen;
    const piece = pieces[idx];
    const from = startAt;
    highlight(piece.el);
    savePosition();

    const u = new SpeechSynthesisUtterance(
      from ? piece.text.slice(from) : piece.text,
    );
    const v = findVoice(voiceId);
    if (v) {
      u.voice = v;
      u.lang = v.lang;
    } else u.lang = "en";
    u.rate = rate;
    u.volume = volume;

    let ended = false;
    const next = () => {
      if (ended || myGen !== gen) return;
      ended = true;
      learnPace(piece.len - from, Date.now() - pieceStart);
      idx++;
      startAt = 0;
      speakCurrent();
    };

    let started = false;
    u.onstart = () => {
      if (myGen !== gen) return;
      started = true;
      everStarted = true;
      pieceStart = Date.now();
    };
    u.onend = next;
    u.onerror = (e) => {
      if (myGen !== gen) return;
      const err = e && e.error;
      if (err === "interrupted" || err === "canceled") return;
      if (err === "not-allowed") {
        // The browser wants a tap before it will speak (page just opened).
        playing = false;
        stopSpeech();
        releaseScreen();
        opts.onState("paused");
        if (opts.onError)
          opts.onError("Tap play to keep listening. Your browser needs a tap first.");
        return;
      }
      next(); // skip a piece the voice choked on rather than stall
    };

    current = u;
    pieceStart = Date.now();
    synth.speak(u);

    // Some browsers occasionally never fire onend. If speech has gone quiet
    // for a while, move on.
    clearInterval(watchdog);
    let quiet = 0;
    watchdog = setInterval(() => {
      if (myGen !== gen) return clearInterval(watchdog);
      // The voice never started at all: stop rather than race silently
      // through the chapter.
      if (!started && !everStarted) {
        if (Date.now() - pieceStart < 5000) return;
        playing = false;
        stopSpeech();
        releaseScreen();
        opts.onState("paused");
        if (opts.onError)
          opts.onError(
            "The voice didn't start. Try another voice, or tap play again.",
          );
        return;
      }
      if (synth.speaking || synth.pending) {
        quiet = 0;
        return;
      }
      if (Date.now() - pieceStart < 1500) return;
      if (++quiet >= 2) next();
    }, 1000);
  }

  // iPhones mute website speech when the phone is on Silent.
  const isIOS =
    /iP(hone|ad|od)/.test(navigator.userAgent) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  let silentHintShown = false;

  function start() {
    playing = true;
    if (isIOS && !silentHintShown && opts && opts.onNote) {
      silentHintShown = true;
      opts.onNote("No sound? Turn off Silent mode. iPhones mute website speech while on Silent.");
    }
    holdScreen();
    clearInterval(ticker);
    ticker = setInterval(reportTime, 250);
    if (synth.paused) synth.resume(); // iOS can be left paused
    // Chrome can drop an utterance queued right after cancel(); give it a beat.
    // Only cancel our own speech: cancelling the silent iOS unlock line and
    // speaking again outside the tap gets blocked on iPhone.
    if (current) {
      stopSpeech();
      ticker = setInterval(reportTime, 250);
      setTimeout(speakCurrent, 80);
    } else {
      speakCurrent();
    }
  }

  function finish() {
    playing = false;
    stopSpeech();
    releaseScreen();
    highlight(null);
    idx = pieces.length;
    startAt = 0;
    clearPosition();
    reportTime();
    if (opts && opts.onEnded) opts.onEnded();
  }

  // Restart the current piece so a new speed/voice takes effect now.
  function restartIfPlaying() {
    if (!playing) return;
    stopSpeech();
    start();
  }

  function jumpTo(i, andPlay, offset) {
    idx = Math.max(0, Math.min(i, pieces.length - 1));
    startAt = offset || 0;
    if (andPlay) {
      if (!playing) opts.onState("playing");
      stopSpeech();
      start();
    } else {
      highlight(pieces[idx] && pieces[idx].el);
      reportTime();
    }
  }

  // How many characters into the paragraph's text the tap landed.
  function tapOffset(e, block) {
    let node = null;
    let off = 0;
    if (document.caretPositionFromPoint) {
      const p = document.caretPositionFromPoint(e.clientX, e.clientY);
      if (p) (node = p.offsetNode), (off = p.offset);
    } else if (document.caretRangeFromPoint) {
      const r = document.caretRangeFromPoint(e.clientX, e.clientY);
      if (r) (node = r.startContainer), (off = r.startOffset);
    }
    if (!node || !block.contains(node)) return 0;
    try {
      const r = document.createRange();
      r.setStart(block, 0);
      r.setEnd(node, off);
      return r.toString().replace(/\s+/g, " ").replace(/^ /, "").length;
    } catch (e2) {
      return 0;
    }
  }

  // Tap any word while listening to read on from that word.
  function onContentClick(e) {
    if (!opts || !document.body.classList.contains("is-listening")) return;
    if (e.target.closest("a, button, input, select, textarea")) return;
    const sel = window.getSelection && window.getSelection();
    if (sel && String(sel).trim()) return; // they were selecting text
    const block = e.target.closest(".tts-para");
    if (!block || !root.contains(block)) return;

    prime();
    const off = tapOffset(e, block);
    let pos = 0;
    for (let i = 0; i < pieces.length; i++) {
      const p = pieces[i];
      if (p.el !== block) continue;
      const lastInBlock =
        i + 1 >= pieces.length || pieces[i + 1].el !== block;
      if (off < pos + p.len + 1 || lastInBlock) {
        let inner = Math.max(0, Math.min(off - pos, p.len));
        // Back up to the start of the tapped word.
        if (inner > 0 && p.text[inner - 1] !== " ")
          inner = p.text.lastIndexOf(" ", inner - 1) + 1;
        if (inner >= p.len - 1) inner = 0;
        jumpTo(i, true, inner);
        return;
      }
      pos += p.len + 1;
    }
  }

  // Unlock speech on iOS: the first speak must happen inside the tap itself,
  // before reader.js does any async work.
  let primed = false;
  function prime() {
    if (primed) return;
    primed = true;
    try {
      const u = new SpeechSynthesisUtterance(" ");
      u.volume = 0;
      synth.speak(u);
    } catch (e) {
      /* ignore */
    }
  }
  ["pl-play", "mini-play"].forEach((id) => {
    const b = document.getElementById(id);
    if (b) b.addEventListener("click", prime, { capture: true });
  });

  // Don't keep talking after the reader leaves the page.
  window.addEventListener("pagehide", () => {
    playing = false;
    stopSpeech();
  });

  const engine = {
    voices() {
      return waitForVoices().then((list) =>
        list.map((v) => ({ id: v.voiceURI, name: voiceLabel(v) })),
      );
    },

    load(o) {
      // A new chapter: drop anything from the last one.
      playing = false;
      stopSpeech();
      if (root) root.removeEventListener("click", onContentClick);
      if (lastEl) lastEl.classList.remove("is-current");
      lastEl = null;

      opts = o;
      key = o.key || "";
      root = o.element;
      rate = o.rate || 1;
      volume = o.volume == null ? 0.8 : o.volume;
      voiceId = o.voice || "";

      blocks = findBlocks(root);
      pieces = [];
      totalChars = 0;
      blocks.forEach((el) => {
        if (el !== root) el.classList.add("tts-para");
        splitParagraph(clean(el.textContent)).forEach((text) => {
          pieces.push({ text, el, start: totalChars, len: text.length });
          totalChars += text.length + 1;
        });
      });
      idx = 0;
      startAt = 0;
      root.addEventListener("click", onContentClick);

      // Pick up where this chapter was left last time.
      const saved = key && readPositions()[key];
      if (saved && saved.i > 0 && saved.i < pieces.length) {
        idx = saved.i;
        setTimeout(() => {
          if (playing || !pieces[idx]) return;
          highlight(pieces[idx].el);
          reportTime();
          if (opts.onNote)
            opts.onNote(
              "Picking up at the highlighted paragraph. Tap any word to start somewhere else.",
            );
        }, 0);
      }

      if (!pieces.length) return Promise.reject(new Error("No text to read."));
      // Returned without waiting on anything, so the tap that pressed play
      // still counts when play() runs (Safari is strict about this).
      return Promise.resolve({ duration: duration(), estimated: true });
    },

    play() {
      if (!pieces.length) return;
      if (idx >= pieces.length) idx = 0; // finished: play again from the top
      start();
    },

    pause() {
      // Real pause/resume is unreliable across browsers (Chrome on Android
      // ignores resume). Stop, and pick up again at the start of the sentence.
      playing = false;
      stopSpeech();
      releaseScreen();
      reportTime();
    },

    seek(seconds) {
      if (!pieces.length) return;
      const target = seconds * cps * rate;
      let i = pieces.findIndex((p) => p.start + p.len > target);
      if (i === -1) i = pieces.length - 1;
      jumpTo(i, playing);
    },

    // Start of a part of the page (a chapter, in a range).
    seekToElement(el, andPlay) {
      const i = pieces.findIndex((p) => el.contains(p.el));
      if (i !== -1) jumpTo(i, andPlay);
    },

    setRate(r) {
      rate = r || 1;
      restartIfPlaying();
      reportTime();
    },

    setVolume(v) {
      volume = v; // takes effect from the next sentence
    },

    setVoice(id) {
      voiceId = id;
      restartIfPlaying();
    },
  };

  if (window.EROE && EROE.registerTTS) EROE.registerTTS(engine);
  else window.EROE_TTS = engine;
})();
