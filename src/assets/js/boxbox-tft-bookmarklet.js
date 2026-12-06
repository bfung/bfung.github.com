/* ============================================================================
 * BoxBox TFT community patch — bookmarklet source (readable version)
 * Version 1.0.0 — 2026-12-06
 *
 * Live site: https://na.boxboxtft.com  (Angular SPA, Set 19 Bootcamp)
 * Live API:  https://api.boxboxtft.com (no auth, bare fetch)
 *
 * What it does, on the already-loaded page, with no change to the site UI:
 *  1. Partial-name search on /community. The site's own search endpoint is
 *     exact-Riot-ID-only, so this patch intercepts just that one search
 *     request, looks the query up in a full leaderboard index built from the
 *     public paged endpoint, and answers with the page the best match is on.
 *     The site's own navigation, "Player not found." message and white
 *     `searched` highlight then run exactly as before.
 *  2. Faster scrolling, no visual change: content-visibility on off-screen
 *     rows (they skip layout/paint until near the viewport) plus lazy/async
 *     loading for row images, re-applied on every board re-render.
 *
 * Strong variant (BBX_STRONG = true, built by build.py): additionally
 * flattens the cards (no backdrop blur, no shadows, flat lilac background)
 * and hides the page glow overlay. That IS a visible change — it is a
 * separate, clearly labelled bookmarklet, never the default.
 *
 * Robustness rules followed throughout:
 *  - Only stable DOM selectors (app-cboard-card, input.searchbar, ...) and
 *    the public API URLs. No _ngcontent-* hashes, no bundle filenames, no
 *    minified class names, no hardcoded participant/page counts — TotalPages
 *    is read from page 1 at runtime.
 *  - Idempotent: a second click re-applies instead of re-wrapping fetch.
 *  - Fail soft: if the index cannot be built, or the API/structure changed,
 *    search falls back to the site's native exact-only behaviour and the
 *    scroll fix still applies. Nothing is thrown at the user.
 *  - Timers, the floating navbar, dialogs and the modal are never touched.
 *
 * Minifier constraints (see build.py): single quotes only, no template
 * literals, no regex literals, no literal % character, no double quotes.
 * ========================================================================== */
(function () {
  'use strict';

  var VERSION = '1.0.0';
  var BBX_STRONG = false; /* build.py flips this to true for the Strong build */
  var SITE_HOST = 'na.boxboxtft.com';
  var API_ORIGIN = 'https://api.boxboxtft.com';
  var REGION = 'NA';
  var CACHE_KEY = 'bbx-community-index-v1';
  var CACHE_TTL_MS = 3600000; /* 1 hour, per tab (sessionStorage) */
  var FETCH_CONCURRENCY = 4; /* small pool: never 26 parallel requests */
  var STYLE_ID = 'bbx-patch';
  var TOAST_ID = 'bbx-toast';

  /* ---------------- small helpers ---------------- */

  function $(sel, root) {
    try { return (root || document).querySelector(sel); } catch (e) { return null; }
  }

  function $all(sel, root) {
    try { return (root || document).querySelectorAll(sel); } catch (e) { return []; }
  }

  function lower(s) { return String(s == null ? '' : s).toLowerCase(); }

  function nowMs() { return new Date().getTime(); }

  function trim(s) {
    s = String(s == null ? '' : s);
    var a = 0, b = s.length;
    while (a < b && s.charCodeAt(a) <= 32) a++;
    while (b > a && s.charCodeAt(b - 1) <= 32) b--;
    return s.slice(a, b);
  }

  /* Tiny auto-dismissing status note. This is patch feedback, not a site
     UI change: it removes itself after 3 seconds. */
  function toast(msg) {
    try {
      var old = document.getElementById(TOAST_ID);
      if (old && old.parentNode) old.parentNode.removeChild(old);
      var t = document.createElement('div');
      t.id = TOAST_ID;
      t.textContent = msg;
      t.style.position = 'fixed';
      t.style.right = '16px';
      t.style.bottom = '76px';
      t.style.zIndex = '999999';
      t.style.maxWidth = '320px';
      t.style.padding = '10px 14px';
      t.style.borderRadius = '10px';
      t.style.background = '#211232';
      t.style.color = '#fff';
      t.style.font = '13px sans-serif';
      t.style.boxShadow = '0 4px 24px rgba(0,0,0,0.35)';
      document.body.appendChild(t);
      setTimeout(function () { if (t.parentNode) t.parentNode.removeChild(t); }, 3000);
    } catch (e) { /* toast is best-effort only */ }
  }

  /* ---------------- scroll fix ---------------- */

  function cssText() {
    /* Default: no-visual-change subset only. display:block on the row host
       is required for content-visibility to apply; the host already wraps
       a 100%-wide block card, so layout is unchanged. 72px = 64px row + 8px gap. */
    var css = 'app-cboard-card{display:block;content-visibility:auto;contain-intrinsic-size:auto 72px}';
    if (BBX_STRONG) {
      /* VISIBLE CHANGE — Strong variant only. Flat lilac is the base colour
         already in the card gradient stack; the glow overlay is the
         .community::before soft_glow layer. */
      css += 'div.cboard-card{backdrop-filter:none !important;-webkit-backdrop-filter:none !important;box-shadow:none !important;background:#ebe1ff !important}';
      css += 'div.community::before{display:none !important}';
    }
    return css;
  }

  function injectStyle() {
    var el = document.getElementById(STYLE_ID);
    if (!el) {
      el = document.createElement('style');
      el.id = STYLE_ID;
      (document.head || document.documentElement).appendChild(el);
    }
    if (el.textContent !== cssText()) el.textContent = cssText();
  }

  /* Images are eager in the site markup. Marking them lazy/async costs
     nothing visually and keeps off-screen rows from decoding images early. */
  function lazyImages(root) {
    var imgs = $all('app-cboard-card img, .player-avatar img, .rank-icon img', root || document);
    for (var i = 0; i < imgs.length; i++) {
      try {
        if (imgs[i].getAttribute('loading') !== 'lazy') imgs[i].setAttribute('loading', 'lazy');
        if (imgs[i].getAttribute('decoding') !== 'async') imgs[i].setAttribute('decoding', 'async');
      } catch (e) { /* ignore one bad node */ }
    }
  }

  /* ---------------- player index ---------------- */

  var index = null; /* [{n: Name, p: Placement, g: page}] */
  var indexAt = 0;
  var indexPromise = null;
  var origFetch = null;

  var state = {
    lastHit: null, /* {name, page, placement} of the last successful search */
    markedEl: null, /* inner div.cboard-card we added .searched to */
    docWired: false
  };

  function readCache() {
    try {
      var raw = sessionStorage.getItem(CACHE_KEY);
      if (!raw) return null;
      var data = JSON.parse(raw);
      if (!data || !data.ts || !data.entries || !data.entries.length) return null;
      if (nowMs() - data.ts > CACHE_TTL_MS) return null;
      if (typeof data.entries[0].n !== 'string') return null;
      return data;
    } catch (e) { return null; }
  }

  function writeCache(entries) {
    try { sessionStorage.setItem(CACHE_KEY, JSON.stringify({ ts: nowMs(), entries: entries })); } catch (e) { /* private mode / quota: ignore */ }
  }

  function pageEntries(d, pageNum) {
    var out = [];
    if (!d || !d.Participants || typeof d.Participants.length !== 'number') return out;
    for (var i = 0; i < d.Participants.length; i++) {
      var pt = d.Participants[i];
      if (pt && typeof pt.Name === 'string' && pt.Name) {
        out.push({ n: pt.Name, p: (typeof pt.Placement === 'number' ? pt.Placement : 0), g: pageNum });
      }
    }
    return out;
  }

  function fetchPage(pageNum) {
    return origFetch(API_ORIGIN + '/api/leaderboard/community/' + REGION + '?page=' + pageNum)
      .then(function (r) { return r.json(); });
  }

  /* Fetch page 1, read TotalPages from it (never hardcoded), then the rest
     in a small pool. A failed page is skipped — a partial index still
     answers most searches, and a miss falls through to native search. */
  function buildIndex() {
    return fetchPage(1).then(function (d) {
      var totalPages = d && d.TotalPages;
      if (!d || typeof totalPages !== 'number' || totalPages < 1 || !d.Participants) return null;
      var entries = pageEntries(d, 1);
      if (totalPages === 1) return entries;
      var rest = [];
      for (var p = 2; p <= totalPages; p++) rest.push(p);
      var cursor = 0;
      function worker() {
        if (cursor >= rest.length) return Promise.resolve();
        var pg = rest[cursor++];
        return fetchPage(pg).then(function (dd) {
          entries.push.apply(entries, pageEntries(dd, pg));
        }).catch(function () { /* one failed page: keep the rest */ }).then(worker);
      }
      var workers = [];
      for (var w = 0; w < FETCH_CONCURRENCY; w++) workers.push(worker());
      return Promise.all(workers).then(function () { return entries; });
    }).catch(function () { return null; });
  }

  function ensureIndex() {
    if (index) return Promise.resolve(index);
    if (indexPromise) return indexPromise;
    var cached = readCache();
    if (cached) {
      index = cached.entries;
      indexAt = cached.ts;
      return Promise.resolve(index);
    }
    indexPromise = buildIndex().then(function (entries) {
      indexPromise = null;
      if (entries && entries.length) {
        index = entries;
        indexAt = nowMs();
        writeCache(entries);
        return index;
      }
      return null;
    });
    return indexPromise;
  }

  function gameName(full) {
    var i = full.indexOf('#');
    return i === -1 ? full : full.slice(0, i);
  }

  /* Ranking: exact full Riot ID first, then game-name starts-with, then any
     substring; ties broken by lowest Placement (best-ranked first). All
     comparisons are case-insensitive; '#' in the query is handled by the
     substring tier. */
  function findPlayer(query) {
    if (!index || !index.length) return null;
    var q = lower(trim(query));
    if (!q) return null;
    var best = null, bestTier = 99, bestPlacement = Infinity;
    for (var i = 0; i < index.length; i++) {
      var e = index[i];
      var name = lower(e.n);
      var tier = -1;
      if (name === q) tier = 0;
      else if (lower(gameName(e.n)).indexOf(q) === 0) tier = 1;
      else if (name.indexOf(q) !== -1) tier = 2;
      if (tier === -1) continue;
      if (tier < bestTier || (tier === bestTier && e.p < bestPlacement)) {
        best = e; bestTier = tier; bestPlacement = e.p;
      }
    }
    return best ? { name: best.n, page: best.g, placement: best.p } : null;
  }

  /* ---------------- search interception ---------------- */

  function searchParam(u) {
    try {
      var url = new URL(u, location.href);
      var v = url.searchParams.get('search');
      if (v !== null && v !== undefined) return v;
    } catch (e) { /* fall through to manual parse */ }
    var i = u.indexOf('search=');
    if (i === -1) return null;
    var tail = u.slice(i + 7);
    var amp = tail.indexOf('&');
    if (amp !== -1) tail = tail.slice(0, amp);
    try { return decodeURIComponent(tail.split('+').join(' ')); } catch (e) { return tail; }
  }

  function isCommunitySearch(u) {
    return u.indexOf('/api/leaderboard/community/') !== -1 && u.indexOf('/search?') !== -1;
  }

  function jsonResponse(obj) {
    return new Response(JSON.stringify(obj), { status: 200, headers: { 'Content-Type': 'application/json' } });
  }

  /* Wrap window.fetch, but ONLY for the community search endpoint. Every
     other request passes straight through to the original fetch, and a
     search we cannot answer (no index, no match, any error) also passes
     through, so native exact-only search keeps working as the fallback. */
  function installFetchPatch() {
    if (origFetch) return;
    if (typeof window.fetch !== 'function') return;
    origFetch = window.fetch.bind(window);
    window.fetch = function (input, opts) {
      var u = '';
      try { u = String((input && input.url) || input); } catch (e) { u = ''; }
      if (!isCommunitySearch(u)) return origFetch(input, opts);
      var q = searchParam(u);
      if (q === null || trim(q) === '') return origFetch(input, opts);
      /* Learn the API origin / region from the real request, so a future
         deploy that moves either does not break the index fetch. */
      try {
        var url = new URL(u, location.href);
        if (url.origin && url.origin.indexOf('http') === 0) API_ORIGIN = url.origin;
        var parts = url.pathname.split('/');
        var ci = parts.indexOf('community');
        if (ci !== -1 && parts[ci + 1]) REGION = parts[ci + 1];
      } catch (e) { /* keep defaults */ }
      return ensureIndex().then(function (idx) {
        var hit = idx ? findPlayer(q) : null;
        if (hit) {
          state.lastHit = hit;
          state.markedEl = null;
          /* The board re-renders after the page jump; re-try the highlight
             in case Angular's own class binding clears it on a tick. */
          setTimeout(tryHighlight, 400);
          setTimeout(tryHighlight, 1500);
          return jsonResponse({ Found: true, Page: hit.page });
        }
        return origFetch(input, opts);
      }).catch(function () { return origFetch(input, opts); });
    };
  }

  /* ---------------- highlight ---------------- */

  /* The site highlights a hit with class `searched` on the inner
     div.cboard-card, but only on an exact case-sensitive match against the
     typed query. We apply the same class for our (partial, case-insensitive)
     match, and re-apply it on every board render while the hit is live,
     because Angular's class binding can clear a hand-added class on the
     next change-detection tick. */
  function clearHighlight() {
    if (state.markedEl) {
      try { state.markedEl.classList.remove('searched'); } catch (e) {}
      state.markedEl = null;
    }
    state.lastHit = null;
  }

  function tryHighlight() {
    if (!state.lastHit) return;
    var want = lower(state.lastHit.name);
    var cards = $all('app-cboard-card');
    for (var i = 0; i < cards.length; i++) {
      var nameEl = $('.player-name p', cards[i]);
      if (!nameEl) continue;
      if (lower(trim(nameEl.textContent)) === want) {
        var inner = $('div.cboard-card', cards[i]);
        if (inner) {
          if (state.markedEl && state.markedEl !== inner) {
            try { state.markedEl.classList.remove('searched'); } catch (e) {}
          }
          try { inner.classList.add('searched'); } catch (e) {}
          state.markedEl = inner;
        }
        return;
      }
    }
  }

  /* ---------------- observers / listeners ---------------- */

  var observer = null;
  var passTimer = null;

  function schedulePass() {
    if (passTimer !== null) return;
    passTimer = setTimeout(function () {
      passTimer = null;
      try { lazyImages(document); } catch (e) {}
      tryHighlight();
    }, 150);
  }

  /* One observer on <body>: the board re-renders on every page jump, and
     Angular's 1s timer ticks mutate the DOM, so a coalesced pass keeps
     lazy images and the highlight current without a scroll listener. */
  function installObserver() {
    if (observer || typeof MutationObserver !== 'function') return;
    try {
      observer = new MutationObserver(function (mutations) {
        for (var i = 0; i < mutations.length; i++) {
          if (mutations[i].addedNodes && mutations[i].addedNodes.length) { schedulePass(); return; }
        }
      });
      observer.observe(document.body || document.documentElement, { childList: true, subtree: true });
    } catch (e) { observer = null; }
  }

  /* Document-level listeners survive Angular re-creating the search box.
     Focus/typing pre-warms the index so the first Enter is usually instant;
     clearing the box clears our highlight (native clearState handles the rest). */
  function installDocListeners() {
    if (state.docWired) return;
    state.docWired = true;
    document.addEventListener('focusin', function (ev) {
      var t = ev && ev.target;
      if (t && t.matches && t.matches('input.searchbar')) ensureIndex();
    });
    document.addEventListener('input', function (ev) {
      var t = ev && ev.target;
      if (t && t.matches && t.matches('input.searchbar')) {
        if (trim(t.value) === '') clearHighlight(); else ensureIndex();
      }
    });
  }

  function reapply() {
    injectStyle();
    lazyImages(document);
    installObserver();
    installDocListeners();
    tryHighlight();
  }

  /* ---------------- install ---------------- */

  function install() {
    /* Idempotent: a second click re-applies instead of re-wrapping fetch. */
    if (window.__bbxPatch) {
      window.__bbxPatch.reapply();
      var st = window.__bbxPatch.status();
      toast('BoxBox patch already active' + (st.indexSize ? ' — index ready, ' + st.indexSize + ' players.' : ' — player index not built yet.'));
      return;
    }
    if (typeof window.fetch !== 'function') {
      toast('BoxBox patch: this browser has no fetch support.');
      return;
    }
    if (location.hostname !== SITE_HOST && location.hostname !== 'boxboxtft.com' && location.hostname.indexOf('.boxboxtft.com') === -1) {
      alert('Open https://na.boxboxtft.com first, then click this bookmarklet again.');
      return;
    }
    /* A bookmarklet cannot survive a full page load, so starting anywhere
       other than /community means: go there, then click the bookmarklet
       once more after the page loads. */
    if (location.pathname !== '/community' && location.pathname !== '/community/') {
      toast('BoxBox patch: opening /community — click the bookmarklet again once it loads.');
      location.href = '/community';
      return;
    }

    window.__bbxPatch = {
      version: VERSION,
      strong: BBX_STRONG,
      reapply: reapply,
      toast: toast,
      status: function () {
        return {
          version: VERSION,
          strong: BBX_STRONG,
          onCommunity: location.pathname === '/community' || location.pathname === '/community/',
          indexSize: index ? index.length : 0,
          indexAgeSec: index ? Math.round((nowMs() - indexAt) / 1000) : null,
          lastHit: state.lastHit
        };
      },
      find: function (q) { return ensureIndex().then(function (idx) { return idx ? findPlayer(q) : null; }); },
      rebuildIndex: function () {
        index = null; indexAt = 0; indexPromise = null;
        try { sessionStorage.removeItem(CACHE_KEY); } catch (e) {}
        return ensureIndex();
      }
    };

    injectStyle();
    installFetchPatch();
    installObserver();
    installDocListeners();
    lazyImages(document);
    setTimeout(function () { ensureIndex(); }, 1500); /* pre-warm in background */
    toast(BBX_STRONG
      ? 'BoxBox patch active (Strong: flat cards, no glow).'
      : 'BoxBox patch active — partial-name search + faster scrolling.');
  }

  try {
    install();
  } catch (e) {
    try { console.warn('[bbx-patch] install failed:', e); } catch (e2) {}
    try { toast('BoxBox patch failed to install — the site may have changed.'); } catch (e3) {}
  }
})();
