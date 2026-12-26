// Unused-CSS gate (check only — never a build transform; nothing is
// removed automatically). For each stylesheet, PurgeCSS reports the
// selectors that match nothing in the built page(s) that load it
// plus the site's JS (JS-injected classes/elements). Any rejected
// selector fails the check: delete it if it is provably dead, or
// safelist it below with a justification if it is intentional.
//
// The CSS-file -> pages mapping is derived from the stylesheet
// <link>s in docs/**/*.html, so a new page/layout is covered without
// touching this script. Source CSS (not the minified build output)
// is checked so reported selectors read as written. Run after
// `npm run build` (`npm run check` does both).
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { PurgeCSS } from "purgecss";

const root = new URL("..", import.meta.url).pathname;
const docsDir = join(root, "docs");

if (!existsSync(join(docsDir, "index.html"))) {
  console.error("docs/index.html missing — run `npm run build` first.");
  process.exit(1);
}

// Intentional selectors with no current match, per source file.
// Keep this minimal: every entry needs its reason.
const SAFELIST = {
  // Reset/media defaults and the h4-h6 heading scale: element-level
  // rules kept so future content using those elements is styled.
  "src/assets/css/style.css": ["picture", "h4", "h5", "h6"],
  // h1,h2,h3 display-font rule; the resume page currently uses no
  // h3, but the heading rule is one deliberate group.
  "src/assets/css/layouts/experimental-resume.css": ["h3"],
};

function walk(dir, ext) {
  const out = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walk(path, ext));
    else if (entry.name.endsWith(ext)) out.push(path);
  }
  return out;
}

// Map each built stylesheet to the built pages that load it.
const cssToPages = new Map();
for (const page of walk(docsDir, ".html")) {
  const html = readFileSync(page, "utf8");
  for (const match of html.matchAll(
    /<link[^>]+rel="stylesheet"[^>]+href="([^"?]+)/g,
  )) {
    const css = match[1].replace(/^\//, "");
    if (!cssToPages.has(css)) cssToPages.set(css, []);
    cssToPages.get(css).push(page);
  }
}

// JS content covers classes/elements injected at runtime
// (palette picker states, data-project DOM, FamilyTreeMe SVG, ...).
// Inline scripts are already part of each page's HTML.
const jsContent = walk(join(root, "src", "assets", "js"), ".js").map(
  (path) => ({ raw: readFileSync(path, "utf8"), extension: "js" }),
);

let failures = 0;
for (const [css, pages] of [...cssToPages].sort()) {
  const srcCss = css.replace(/^assets\//, "src/assets/");
  const content = [
    ...pages.map((path) => ({
      raw: readFileSync(path, "utf8"),
      extension: "html",
    })),
    ...jsContent,
  ];
  const [result] = await new PurgeCSS().purge({
    content,
    css: [{ raw: readFileSync(join(root, srcCss), "utf8") }],
    rejected: true,
    safelist: { standard: SAFELIST[srcCss] ?? [] },
  });
  for (const selector of result.rejected) {
    failures++;
    console.error(
      `check-unused-css: ${srcCss}: selector matches nothing on ` +
        `the ${pages.length} page(s) loading it: ${selector}`,
    );
  }
}

if (failures) {
  console.error(
    `check-unused-css: ${failures} unused selector(s); delete the ` +
      "provably dead ones or safelist with a justification in " +
      "scripts/check-unused-css.mjs.",
  );
  process.exit(1);
}
console.log(
  `check-unused-css: OK (${cssToPages.size} stylesheets, no unused selectors)`,
);
