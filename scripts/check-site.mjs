// Site invariant checks over the source and the built output in docs/.
// Run after `npm run build` (npm run check does both). Every failure
// names the file and the invariant that broke. Zero dependencies
// except ajv for the _data schemas.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import Ajv2020 from "ajv/dist/2020.js";
import addFormats from "ajv-formats";

const root = new URL("..", import.meta.url).pathname;
const failures = [];
const fail = (file, invariant, detail) =>
  failures.push(`${file}: ${invariant}${detail ? ` — ${detail}` : ""}`);

function walk(dir, exts) {
  const out = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walk(path, exts));
    else if (!exts || exts.some((e) => entry.name.endsWith(e))) out.push(path);
  }
  return out;
}
const read = (path) => readFileSync(join(root, path), "utf8");
const rel = (path) => relative(root, path);

const pkg = JSON.parse(read("package.json"));
const site = JSON.parse(read("src/_data/site.json"));

// --- _data JSON validates against schemas/ -------------------------------
{
  const ajv = new Ajv2020({ allErrors: true });
  addFormats(ajv);
  for (const name of ["site", "profile", "resume", "projects", "guides"]) {
    const schema = JSON.parse(read(`schemas/${name}.schema.json`));
    const data = JSON.parse(read(`src/_data/${name}.json`));
    const validate = ajv.compile(schema);
    if (!validate(data)) {
      for (const err of validate.errors) {
        fail(
          `src/_data/${name}.json`,
          `schema schemas/${name}.schema.json`,
          `${err.instancePath || "/"} ${err.message}`,
        );
      }
    }
  }
}

// --- Palette slug consistency --------------------------------------------
// ORDER in palette.js == menu order in palette-picker.njk == slug set
// with token blocks in palettes.css. See AGENTS.md "Layout vs palette".
{
  const paletteJs = read("src/assets/js/palette.js");
  const orderBlock = paletteJs.match(/var ORDER = \[([\s\S]*?)\];/);
  const order = orderBlock
    ? [...orderBlock[1].matchAll(/"([a-z0-9-]+)"/g)].map((m) => m[1])
    : [];
  if (!order.length) {
    fail("src/assets/js/palette.js", "palette ORDER list not found");
  }
  const picker = read("src/_includes/palette-picker.njk");
  const pickerOrder = [
    ...picker.matchAll(/data-palette-option="([a-z0-9-]+)"/g),
  ].map((m) => m[1]);
  if (JSON.stringify(pickerOrder) !== JSON.stringify(order)) {
    fail(
      "src/_includes/palette-picker.njk",
      "palette menu order must equal ORDER in src/assets/js/palette.js",
      `picker [${pickerOrder}] vs ORDER [${order}]`,
    );
  }
  // Must keep reading the SOURCE palettes.css: the built copy is
  // minified (scripts/minify-css.mjs), which drops the attribute
  // quotes this regex relies on.
  const css = read("src/assets/css/palettes.css");
  const cssSlugs = new Set(
    [...css.matchAll(/html\[data-palette="([a-z0-9-]+)"\]/g)].map((m) => m[1]),
  );
  for (const slug of order) {
    if (!cssSlugs.has(slug)) {
      fail(
        "src/assets/css/palettes.css",
        `missing html[data-palette="${slug}"] token block for palette in ORDER`,
      );
    }
  }
  for (const slug of cssSlugs) {
    if (!order.includes(slug)) {
      fail(
        "src/assets/css/palettes.css",
        `html[data-palette="${slug}"] has no matching slug in palette.js ORDER`,
      );
    }
  }
}

// --- Version sync ----------------------------------------------------------
// Asset URLs use the cacheBust filter (content hash), never a hardcoded
// ?v=<semver> query that someone must remember to bump; the RUM init
// version must match package.json (see AGENTS.md Analytics).
{
  for (const file of walk(join(root, "src"), [".njk"])) {
    const text = readFileSync(file, "utf8");
    for (const m of text.matchAll(/\?v=(\d+\.\d+\.\d+)/g)) {
      fail(
        rel(file),
        `hardcoded ?v=${m[1]} cache-bust query is banned; use the cacheBust filter`,
      );
    }
  }
  const rumSrc = read("src/assets/js/rum-init.src.js");
  const rumVersion = rumSrc.match(/version:\s*'([^']+)'/);
  if (!rumVersion || rumVersion[1] !== pkg.version) {
    fail(
      "src/assets/js/rum-init.src.js",
      `RUM version must equal package.json version ${pkg.version}`,
      rumVersion ? `found ${rumVersion[1]}` : "no version found",
    );
  }
}

// --- Built output checks ---------------------------------------------------
const docsDir = join(root, "docs");
if (!existsSync(join(docsDir, "index.html"))) {
  console.error("docs/index.html missing — run `npm run build` first.");
  process.exit(1);
}
const htmlFiles = walk(docsDir, [".html"]).sort();

// Every page loads the RUM bundle and palette.js (palette before paint).
// resume.html is a bare redirect stub: RUM only, no palette.
for (const file of htmlFiles) {
  const text = readFileSync(file, "utf8");
  if (!text.includes("rum-init.js")) {
    fail(rel(file), "built page must load rum-init.js");
  }
  if (!text.includes("palette.js") && rel(file) !== "docs/resume.html") {
    fail(rel(file), "built page must load palette.js");
  }
}

// No PII in the published output: no email, phone, or home zip.
// (Email TLD must be alphabetic so plotly@4.4.0-style pins don't match.)
{
  const email = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/;
  const phone =
    /(?<![\d-])(?:\+?1[\s.-])?\(?\d{3}\)?[\s.-]\d{3}[\s.-]\d{4}(?!\d)/;
  // Home zip, built from char codes so the literal never lands in this
  // public repo — the checker must not publish what it guards against.
  const zip = new RegExp(`\\b${String.fromCharCode(57, 50, 54, 49, 56)}\\b`);
  const textExts = [".html", ".css", ".js", ".json", ".txt", ".xml", ".svg"];
  for (const file of walk(docsDir, textExts)) {
    const text = readFileSync(file, "utf8");
    for (const [label, re] of [
      ["email address", email],
      ["phone number", phone],
      ["home zip code", zip],
    ]) {
      const m = text.match(re);
      if (m)
        fail(rel(file), `no PII in built output (${label})`, `found "${m[0]}"`);
    }
  }
}

// Internal links resolve to files in docs/.
function urlToDocsPath(urlPath) {
  const clean = decodeURIComponent(urlPath.split(/[?#]/)[0]);
  if (clean.endsWith("/")) return join(docsDir, clean, "index.html");
  const direct = join(docsDir, clean);
  if (existsSync(direct) && statSync(direct).isDirectory()) {
    return join(direct, "index.html");
  }
  return direct;
}
// Paths on the same domain served by other GitHub Pages repos, not
// this build — they intentionally have no file in docs/.
const externalPaths = ["/uMatrixRuleGeneralizer/"];
for (const file of htmlFiles) {
  const text = readFileSync(file, "utf8");
  for (const m of text.matchAll(/(?:href|src)="([^"]+)"/g)) {
    let url = m[1];
    if (url.startsWith(site.url)) url = url.slice(site.url.length) || "/";
    if (!url.startsWith("/") || url.startsWith("//")) continue;
    if (externalPaths.some((p) => url.startsWith(p))) continue;
    if (!existsSync(urlToDocsPath(url))) {
      fail(rel(file), "internal link must resolve in docs/", url);
    }
  }
}

// Sitemap (generated from the page collection): no duplicate locs,
// every loc exists, and every built page is listed except the 404 page
// and the resume.html redirect stub. This stays an independent check:
// it compares built HTML files against the sitemap, so a generation
// bug (wrong exclusion, bad URL) still fails here.
{
  const sitemapPath = join(docsDir, "sitemap.xml");
  if (!existsSync(sitemapPath)) {
    fail("docs/sitemap.xml", "sitemap must exist in built output");
  } else {
    const locs = [
      ...readFileSync(sitemapPath, "utf8").matchAll(/<loc>([^<]+)<\/loc>/g),
    ].map((m) => m[1]);
    const locPaths = new Set();
    for (const loc of locs) {
      if (!loc.startsWith(site.url)) {
        fail("docs/sitemap.xml", "sitemap loc must start with site.url", loc);
        continue;
      }
      const path = loc.slice(site.url.length) || "/";
      if (locPaths.has(path)) {
        fail("docs/sitemap.xml", "sitemap loc must not be duplicated", loc);
      }
      locPaths.add(path);
      if (!existsSync(urlToDocsPath(path))) {
        fail("docs/sitemap.xml", "sitemap loc must exist in docs/", loc);
      }
    }
    for (const file of htmlFiles) {
      const relPath = relative(docsDir, file);
      if (relPath === "404.html" || relPath === "resume.html") continue;
      const urlPath = relPath.endsWith("index.html")
        ? `/${relPath.slice(0, -"index.html".length)}`
        : `/${relPath}`;
      if (!locPaths.has(urlPath)) {
        fail(rel(file), "built page must be listed in sitemap.xml", urlPath);
      }
    }
  }
}

// --- Offline / PWA ---------------------------------------------------------
// The whole site must work without a network after the first visit
// (AGENTS.md "Offline / PWA"): docs/sw.js precaches every built file
// (except crawler/marker files), the manifest is valid with real
// icons, every page links the manifest + theme-color, and no built
// page loads anything from another origin. Outbound <a href> links
// are fine; Datadog RUM beacons inside the generated rum-init.js
// bundle are the one deliberate exception.
{
  const swPath = join(docsDir, "sw.js");
  if (!existsSync(swPath)) {
    fail("docs/sw.js", "service worker must exist in built output");
  } else {
    const sw = readFileSync(swPath, "utf8");
    const precacheMatch = sw.match(/const PRECACHE = (\[[\s\S]*?\]);/);
    let precache;
    try {
      precache = precacheMatch ? JSON.parse(precacheMatch[1]) : [];
    } catch {
      precache = [];
    }
    if (!precache.length) {
      fail("docs/sw.js", "PRECACHE list must be present and non-empty");
    }
    const precached = new Set(precache);
    const excluded = new Set([
      "sitemap.xml",
      "robots.txt",
      ".nojekyll",
      "sw.js",
    ]);
    for (const file of walk(docsDir)) {
      const relPath = relative(docsDir, file).split("\\").join("/");
      if (excluded.has(relPath) || relPath.endsWith(".map")) continue;
      if (!precached.has(`/${relPath}`)) {
        fail(
          "docs/sw.js",
          "every built file must be precached for offline use",
          `/${relPath} missing from PRECACHE`,
        );
      }
    }
    for (const url of precache) {
      if (!existsSync(join(docsDir, url))) {
        fail("docs/sw.js", "precached URL must exist in docs/", url);
      }
    }
  }

  const manifestPath = join(docsDir, "manifest.webmanifest");
  if (!existsSync(manifestPath)) {
    fail("docs/manifest.webmanifest", "PWA manifest must exist in output");
  } else {
    let manifest = null;
    try {
      manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
    } catch (err) {
      fail(
        "docs/manifest.webmanifest",
        "manifest must be valid JSON",
        err.message,
      );
    }
    if (manifest) {
      for (const field of ["name", "short_name", "start_url", "display"]) {
        if (!manifest[field]) {
          fail("docs/manifest.webmanifest", `manifest needs ${field}`);
        }
      }
      const iconSizes = new Set();
      for (const icon of manifest.icons || []) {
        iconSizes.add(icon.sizes);
        if (!icon.src || !existsSync(urlToDocsPath(icon.src))) {
          fail(
            "docs/manifest.webmanifest",
            "manifest icon must exist in docs/",
            icon.src || "(no src)",
          );
        }
      }
      for (const size of ["192x192", "512x512"]) {
        if (!iconSizes.has(size)) {
          fail("docs/manifest.webmanifest", `manifest needs a ${size} icon`);
        }
      }
    }
  }

  const isExternal = (url) =>
    /^(?:https?:)?\/\//.test(url) &&
    !url.startsWith(`${site.url}/`) &&
    url !== site.url;
  const bannedHosts =
    /fonts\.googleapis\.com|fonts\.gstatic\.com|cdn\.jsdelivr\.net|gravatar\.com/;
  for (const file of htmlFiles) {
    const text = readFileSync(file, "utf8");
    if (!text.includes('rel="manifest"')) {
      fail(rel(file), "built page must link the PWA manifest");
    }
    if (!text.includes('name="theme-color"')) {
      fail(rel(file), "built page must set a theme-color");
    }
    if (bannedHosts.test(text)) {
      fail(rel(file), "built page must not reference a third-party load host");
    }
    // Runtime loads only: src/href on load-bearing tags, not <a href>.
    for (const m of text.matchAll(
      /<(?:link|script|img|iframe|source|video|audio|embed|input)\b[^>]*?\b(?:src|href)="([^"]+)"/g,
    )) {
      if (isExternal(m[1])) {
        fail(rel(file), "no external runtime loads (offline site)", m[1]);
      }
    }
    for (const m of text.matchAll(
      /<meta[^>]+(?:property="og:image"|name="twitter:image")[^>]+content="([^"]+)"/g,
    )) {
      if (!m[1].startsWith(`${site.url}/`)) {
        fail(rel(file), "og/twitter image must be same-origin", m[1]);
      }
    }
  }
  for (const file of walk(docsDir, [".css"])) {
    const text = readFileSync(file, "utf8");
    if (bannedHosts.test(text)) {
      fail(rel(file), "built CSS must not reference a third-party load host");
    }
    for (const m of text.matchAll(
      /(?:url\(\s*['"]?|@import\s+['"])([^'")]+)/g,
    )) {
      if (isExternal(m[1].trim())) {
        fail(rel(file), "no external CSS loads (offline site)", m[1]);
      }
    }
  }
  for (const file of walk(docsDir, [".js"])) {
    const relPath = rel(file);
    // Generated RUM bundle (Datadog beacons) and minified vendor
    // bundles are exempt from source scanning; their load URLs are
    // checked in the HTML above.
    if (relPath === "docs/assets/js/rum-init.js") continue;
    if (relPath.startsWith("docs/assets/js/vendor/")) continue;
    const text = readFileSync(file, "utf8");
    if (bannedHosts.test(text)) {
      fail(relPath, "built JS must not reference a third-party load host");
    }
    for (const m of text.matchAll(/\bfetch\(\s*['"]([^'"]+)['"]/g)) {
      if (isExternal(m[1])) {
        fail(relPath, "no external fetch targets (offline site)", m[1]);
      }
    }
  }
}

// --- Built CSS is minified ----------------------------------------------
// scripts/minify-css.mjs minifies docs/assets/css/ in place during
// `npm run build`. If that step is ever dropped from the build chain,
// built CSS would silently ship unminified; byte-identity with the
// source file is the tell.
{
  for (const file of walk(join(root, "docs", "assets", "css"), [".css"])) {
    const srcPath = join(root, "src", relative(join(root, "docs"), file));
    if (!existsSync(srcPath)) {
      fail(rel(file), "built CSS has no src counterpart");
    } else if (readFileSync(file).equals(readFileSync(srcPath))) {
      fail(
        rel(file),
        "built CSS must be minified (byte-identical to src; " +
          "did scripts/minify-css.mjs drop out of the build?)",
      );
    }
  }
}

if (failures.length) {
  console.error(`check-site: ${failures.length} failure(s)`);
  for (const f of failures) console.error(`  ✖ ${f}`);
  process.exit(1);
}
console.log(
  `check-site: OK (${htmlFiles.length} built pages, palette/version/PII/links/sitemap/_data schemas/offline)`,
);
