// Color palettes: layout and color are independent axes. The URL picks
// the layout (markup, typography, shape); this file picks the palette
// (colors only) and remembers it in localStorage (bfung-palette),
// setting data-palette on <html>. src/assets/css/palettes.css turns
// that attribute into --palette-* color tokens every layout consumes,
// so changing palette never navigates and never changes the layout,
// and visiting a layout URL never changes the palette.
//
// This file must stay tiny and dependency-free: every page loads it
// synchronously in <head>, before the stylesheets, so data-palette
// (and data-theme, below) are set before the first paint — no flash
// of the wrong colors.
//
// Precedence for the initial palette:
//   1. ?palette=<slug> wins and is persisted; ?palette=none resets to
//      the initial palette (Classic Indigo). The legacy ?vibe= parameter
//      is accepted as an alias with the same rules.
//   2. The stored bfung-palette slug, if valid.
//   3. Legacy migration: a valid stored bfung-vibe slug (the old
//      site-wide theme picker) becomes the palette, is persisted
//      under the new key, and the legacy key is removed. An absent
//      or invalid legacy value means the initial palette.
//   4. Otherwise the initial palette, Classic Indigo. It is not
//      persisted in this case: absence means "no choice yet", so the
//      initial experience can change without overriding a choice.
// Unknown slugs are ignored, never stored, so a stale or mistyped
// value can never leave a page half-colored.
//
// Light/dark: Classic Indigo is the one palette with light and dark
// variants, so data-theme is also set here — from the saved
// color-scheme choice, else the OS preference — which makes the dark
// variant work on every layout. The variant button inside the picker
// is shown only while Classic Indigo is active (every other palette
// is a fixed look); this file owns its click and follows OS changes
// while no variant choice is pinned.
//
// Picker UI: this file also wires every palette picker on the page
// (src/_includes/palette-picker.njk) — tap the main button to cycle,
// the chevron or a long press opens the full menu, arrow/Home/End/Esc
// keys operate it, changes are announced via a polite live region.
// window.BfungPalette exposes get/label/palettes/order/set/next/reset
// and fires bfung:palette-change {slug, label} on change.
(function () {
  "use strict";

  // Keep in step with src/assets/css/palettes.css and the menu order
  // in src/_includes/palette-picker.njk. This is also the cycle order
  // for the picker's tap-to-cycle button.
  var PALETTES = {
    "classic-indigo": "Classic Indigo",
    "tech-modern": "Tech Modern",
    "art-deco": "Art Deco",
    "conservative": "Conservative",
    "experimental": "Experimental",
    "mid-century": "Mid-Century",
    "minimalist": "Minimalist",
    "neubrutalist": "Neubrutalist",
    "swiss": "Swiss",
  };
  var ORDER = [
    "classic-indigo",
    "tech-modern",
    "art-deco",
    "conservative",
    "experimental",
    "mid-century",
    "minimalist",
    "neubrutalist",
    "swiss",
  ];
  var INITIAL = "classic-indigo";
  var KEY = "bfung-palette";
  var LEGACY_KEY = "bfung-vibe";
  // Fixed dark palettes (color-scheme: dark in palettes.css). Classic
  // Indigo is dark only in its dark variant, so it is not listed here.
  var DARK_PALETTES = ["tech-modern", "art-deco", "experimental"];

  function isValid(slug) {
    return !!slug && Object.prototype.hasOwnProperty.call(PALETTES, slug);
  }

  function readKey(key) {
    try {
      return window.localStorage.getItem(key);
    } catch (e) {
      return null;
    }
  }

  function store(slug) {
    try {
      window.localStorage.setItem(KEY, slug);
    } catch (e) {
      // Private mode / blocked storage: the palette still applies to
      // this page load via data-palette; it just will not persist.
    }
  }

  function removeLegacy() {
    try {
      window.localStorage.removeItem(LEGACY_KEY);
    } catch (e) {
      // Blocked storage: nothing to migrate or clean up.
    }
  }

  function currentSlug() {
    var slug = document.documentElement.getAttribute("data-palette");
    return isValid(slug) ? slug : INITIAL;
  }

  function labelFor(slug) {
    return PALETTES[isValid(slug) ? slug : currentSlug()];
  }

  // The light/dark toggle only does something for Classic Indigo, the
  // one palette with both variants, so disable it (with the reason in
  // the title) for every fixed-look palette. The button does not
  // exist yet when this file runs in <head>, so this is a no-op on
  // first paint and the DOM-ready handler below re-syncs it.
  // The variant button lives inside the picker include and is shown
  // by CSS only while Classic Indigo is active; nothing to sync here
  // beyond its label, which names the variant it will switch to.
  function syncThemeToggle() {
    var dark = document.documentElement.getAttribute("data-theme") === "dark";
    var toggles = document.querySelectorAll("[data-palette-variant]");
    for (var i = 0; i < toggles.length; i++) {
      toggles[i].title =
        "Classic Indigo: switch to " + (dark ? "light" : "dark") + " variant";
      toggles[i].setAttribute(
        "aria-label",
        "Toggle light/dark variant of the Classic Indigo palette (currently " +
          (dark ? "dark" : "light") + ")"
      );
    }
  }

  // The color-scheme meta is a single value, so it must name the
  // active palette's darkness — not the Classic Indigo variant, which
  // is meaningless under a fixed palette (a light palette with a dark
  // OS scheme would otherwise tell the browser to render dark chrome
  // and form controls on a light page). palettes.css sets the CSS
  // color-scheme property per palette the same way; this keeps the
  // meta (read before CSS) in agreement on pages that carry one.
  function syncColorSchemeMeta() {
    var meta = document.querySelector('meta[name="color-scheme"]');
    if (!meta) return;
    var slug = currentSlug();
    meta.content =
      slug === "classic-indigo"
        ? document.documentElement.getAttribute("data-theme") === "dark"
          ? "dark"
          : "light"
        : DARK_PALETTES.indexOf(slug) !== -1
          ? "dark"
          : "light";
  }

  function applyTheme(theme, persist) {
    document.documentElement.setAttribute("data-theme", theme);
    syncColorSchemeMeta();
    if (persist) {
      try {
        window.localStorage.setItem("color-scheme", theme);
      } catch (e) {
        // Blocked storage: the variant applies to this page only.
      }
    }
    syncThemeToggle();
  }

  function apply(slug, silent) {
    document.documentElement.setAttribute("data-palette", slug);
    syncColorSchemeMeta();
    syncThemeToggle();
    if (!silent) {
      try {
        window.dispatchEvent(
          new CustomEvent("bfung:palette-change", {
            detail: { slug: slug, label: labelFor(slug) },
          })
        );
      } catch (e) {
        // Very old browsers without CustomEvent: the picker re-syncs
        // from data-palette on its own events instead.
      }
    }
  }

  function setPalette(slug) {
    if (!isValid(slug)) return currentSlug();
    store(slug);
    apply(slug, false);
    return slug;
  }

  // --- Initial palette + light/dark, before first paint -------------
  var params = new URLSearchParams(window.location.search);
  var param = params.has("palette") ? params.get("palette") : params.get("vibe");
  var stored = readKey(KEY);
  var legacy = readKey(LEGACY_KEY);
  var initial;

  if (param === "none") {
    initial = INITIAL;
    store(initial);
  } else if (isValid(param)) {
    initial = param;
    store(initial);
  } else if (isValid(stored)) {
    initial = stored;
  } else if (isValid(legacy)) {
    // Migrate the old theme choice to a palette choice.
    initial = legacy;
    store(initial);
  } else {
    initial = INITIAL;
  }
  // The legacy key has done its job (migrated, superseded, or invalid);
  // never let it resurrect an old choice later.
  if (legacy !== null) removeLegacy();
  apply(initial, true);

  var savedTheme = readKey("color-scheme");
  var theme =
    savedTheme === "light" || savedTheme === "dark"
      ? savedTheme
      : window.matchMedia &&
        window.matchMedia("(prefers-color-scheme: dark)").matches
        ? "dark"
        : "light";
  document.documentElement.setAttribute("data-theme", theme);
  // apply() above ran before data-theme was set; sync the meta again
  // now that both attributes are known.
  syncColorSchemeMeta();

  // --- Picker wiring ---------------------------------------------------
  // Every .bf-palette-picker on the page is wired; they all stay in
  // sync through the bfung:palette-change event.
  var pickers = [];
  var pickerSeq = 0;

  function syncPickers(announceChange) {
    var slug = currentSlug();
    var label = labelFor(slug);
    pickers.forEach(function (picker, index) {
      if (picker.cycleBtn) {
        picker.cycleBtn.setAttribute(
          "aria-label",
          "Color palette: " + label +
            " — tap for next color palette, hold or use the arrow for all color palettes"
        );
      }
      if (picker.cycleName) picker.cycleName.textContent = label;
      picker.options.forEach(function (option) {
        option.setAttribute(
          "aria-checked",
          String(option.getAttribute("data-palette-option") === slug)
        );
      });
      // One live region announces; the rest stay quiet so a page with
      // several pickers does not announce the same change repeatedly.
      if (picker.announce) {
        picker.announce.textContent =
          announceChange && index === 0
            ? "Color palette changed to " + label
            : "";
      }
    });
  }

  function closeMenu(picker, focusBack) {
    if (!picker.menu || !picker.menuOpen) return;
    picker.menu.hidden = true;
    picker.menuOpen = false;
    if (picker.menuBtn) {
      picker.menuBtn.setAttribute("aria-expanded", "false");
      if (focusBack) picker.menuBtn.focus();
    }
  }

  function openMenu(picker, focusLast) {
    if (!picker.menu || picker.menuOpen) return;
    pickers.forEach(function (other) {
      if (other !== picker) closeMenu(other, false);
    });
    picker.menu.hidden = false;
    picker.menuOpen = true;
    if (picker.menuBtn) picker.menuBtn.setAttribute("aria-expanded", "true");
    var target = focusLast
      ? picker.options[picker.options.length - 1]
      : picker.options.filter(function (option) {
          return option.getAttribute("aria-checked") === "true";
        })[0] || picker.options[0];
    if (target) target.focus();
  }

  function wirePicker(root) {
    var picker = {
      root: root,
      cycleBtn: root.querySelector("[data-palette-cycle]"),
      menuBtn: root.querySelector("[data-palette-menu-btn]"),
      menu: root.querySelector("[data-palette-menu]"),
      announce: root.querySelector("[data-palette-announce]"),
      cycleName: root.querySelector("[data-palette-cycle-name]"),
      options: Array.prototype.slice.call(
        root.querySelectorAll("[data-palette-option]")
      ),
      menuOpen: false,
    };
    pickers.push(picker);

    // The include carries no ids (a page may have several pickers), so
    // mint one here for aria-controls.
    if (picker.menu && picker.menuBtn) {
      pickerSeq += 1;
      if (!picker.menu.id) picker.menu.id = "bf-palette-menu-" + pickerSeq;
      picker.menuBtn.setAttribute("aria-controls", picker.menu.id);
    }

    if (picker.cycleBtn) {
      var longPressTimer = null;
      var longPressFired = false;
      var pressActive = false;
      picker.cycleBtn.addEventListener("click", function () {
        if (longPressFired) {
          longPressFired = false;
          return;
        }
        window.BfungPalette.next();
      });
      // Long press (500ms) opens the menu instead of cycling. The
      // click that follows a long press is suppressed via the flag.
      // The flag must never outlive the press: if the pointer is
      // released off the button (or the press is cancelled) no click
      // follows to consume it, and a stale flag would swallow the
      // next legitimate tap. So release/cancel are watched on window,
      // and a short fallback timeout clears the flag after an
      // on-button release in case the click never arrives.
      picker.cycleBtn.addEventListener("pointerdown", function (e) {
        if (e.button !== 0) return; // right/middle click: contextmenu path
        pressActive = true;
        longPressFired = false;
        clearTimeout(longPressTimer);
        longPressTimer = setTimeout(function () {
          longPressFired = true;
          openMenu(picker, false);
        }, 500);
      });
      picker.cycleBtn.addEventListener("pointerleave", function () {
        clearTimeout(longPressTimer);
      });
      ["pointerup", "pointercancel"].forEach(function (evt) {
        window.addEventListener(evt, function (e) {
          if (!pressActive) return;
          pressActive = false;
          clearTimeout(longPressTimer);
          if (!longPressFired) return;
          if (evt === "pointercancel" || e.target !== picker.cycleBtn) {
            // No click will follow this press; do not leave the flag
            // set for the next tap.
            longPressFired = false;
          } else {
            // Released on the button: the click that follows consumes
            // the flag; this only covers that click never arriving.
            setTimeout(function () {
              longPressFired = false;
            }, 300);
          }
        });
      });
      picker.cycleBtn.addEventListener("contextmenu", function (e) {
        e.preventDefault();
        clearTimeout(longPressTimer);
        // A touch long-press can surface as contextmenu while the
        // primary press is still held; suppress the click that
        // follows its release. A mouse right-click has no press and
        // no following click, so it must not set the flag.
        if (pressActive) longPressFired = true;
        openMenu(picker, false);
      });
    }

    if (picker.menuBtn) {
      picker.menuBtn.addEventListener("click", function () {
        if (picker.menuOpen) closeMenu(picker, false);
        else openMenu(picker, false);
      });
      picker.menuBtn.addEventListener("keydown", function (e) {
        if (e.key === "ArrowDown" || e.key === "ArrowUp") {
          e.preventDefault();
          openMenu(picker, e.key === "ArrowUp");
        }
      });
    }

    var variantBtn = root.querySelector("[data-palette-variant]");
    if (variantBtn) {
      variantBtn.addEventListener("click", function () {
        var dark =
          document.documentElement.getAttribute("data-theme") === "dark";
        applyTheme(dark ? "light" : "dark", true);
      });
    }

    picker.options.forEach(function (option) {
      option.addEventListener("click", function () {
        setPalette(option.getAttribute("data-palette-option"));
        closeMenu(picker, true);
      });
    });

    if (picker.menu) {
      picker.menu.addEventListener("keydown", function (e) {
        var idx = picker.options.indexOf(document.activeElement);
        if (e.key === "Escape") {
          e.preventDefault();
          closeMenu(picker, true);
        } else if (e.key === "ArrowDown") {
          e.preventDefault();
          (picker.options[idx + 1] || picker.options[0]).focus();
        } else if (e.key === "ArrowUp") {
          e.preventDefault();
          (picker.options[idx - 1] ||
            picker.options[picker.options.length - 1]).focus();
        } else if (e.key === "Home") {
          e.preventDefault();
          picker.options[0].focus();
        } else if (e.key === "End") {
          e.preventDefault();
          picker.options[picker.options.length - 1].focus();
        } else if (e.key === "Tab") {
          closeMenu(picker, false);
        }
      });
    }

    return picker;
  }

  function wirePickers() {
    var roots = document.querySelectorAll(".bf-palette-picker");
    for (var i = 0; i < roots.length; i++) wirePicker(roots[i]);
    syncThemeToggle();
    syncPickers(false);
  }

  document.addEventListener("click", function (e) {
    pickers.forEach(function (picker) {
      if (picker.menuOpen && !picker.root.contains(e.target)) {
        closeMenu(picker, false);
      }
    });
  });
  document.addEventListener("keydown", function (e) {
    if (e.key !== "Escape") return;
    pickers.forEach(function (picker) {
      if (picker.menuOpen) closeMenu(picker, true);
    });
  });
  window.addEventListener("bfung:palette-change", function () {
    syncPickers(true);
  });
  // Keep open tabs in step when the palette or the Classic Indigo
  // variant changes in another tab. A removed key (newValue null)
  // means the choice was cleared there, so fall back the same way a
  // fresh load with no stored choice would: initial palette, and the
  // OS scheme for the variant. e.key null is localStorage.clear().
  window.addEventListener("storage", function (e) {
    if (e.key === KEY || e.key === null) {
      var slug = isValid(e.newValue) ? e.newValue : INITIAL;
      if (slug !== currentSlug()) apply(slug, false);
    }
    if (e.key === "color-scheme" || e.key === null) {
      var theme =
        e.newValue === "light" || e.newValue === "dark"
          ? e.newValue
          : window.matchMedia &&
              window.matchMedia("(prefers-color-scheme: dark)").matches
            ? "dark"
            : "light";
      if (theme !== document.documentElement.getAttribute("data-theme")) {
        applyTheme(theme, false);
      }
    }
  });

  // Follow OS light/dark changes while no variant choice is pinned.
  if (window.matchMedia) {
    var darkQuery = window.matchMedia("(prefers-color-scheme: dark)");
    var onSchemeChange = function (e) {
      var saved = readKey("color-scheme");
      if (saved !== "light" && saved !== "dark") {
        applyTheme(e.matches ? "dark" : "light", false);
      }
    };
    if (darkQuery.addEventListener) {
      darkQuery.addEventListener("change", onSchemeChange);
    } else if (darkQuery.addListener) {
      darkQuery.addListener(onSchemeChange);
    }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", wirePickers);
  } else {
    wirePickers();
  }

  window.BfungPalette = {
    get: currentSlug,
    label: labelFor,
    palettes: PALETTES,
    order: ORDER.slice(),
    set: setPalette,
    next: function () {
      var idx = ORDER.indexOf(currentSlug());
      return setPalette(ORDER[(idx + 1) % ORDER.length]);
    },
    reset: function () {
      return setPalette(INITIAL);
    },
  };

  // Offline: register the service worker (docs/sw.js, generated by
  // scripts/build-sw.mjs) that precaches the whole site. Registration
  // lives here because palette.js is the one script every page loads;
  // it runs after window load so it never competes with first paint.
  // Localhost is skipped so `npm run dev` previews are never served
  // stale from the precache — append ?sw=1 to test offline locally
  // (once registered, the worker controls the origin until
  // unregistered in devtools). See AGENTS.md "Offline / PWA".
  if ("serviceWorker" in navigator) {
    var host = window.location.hostname;
    var isLocal =
      host === "localhost" || host === "127.0.0.1" || host === "[::1]";
    var forceSw = /[?&]sw=1(?:&|$)/.test(window.location.search);
    if (!isLocal || forceSw) {
      var registerSw = function () {
        navigator.serviceWorker
          .register("/sw.js", { updateViaCache: "none" })
          .catch(function () {
            // Offline support is progressive enhancement; a failed
            // registration must never break the page.
          });
      };
      if (document.readyState === "complete") {
        registerSw();
      } else {
        window.addEventListener("load", registerSw);
      }
    }
  }
})();
