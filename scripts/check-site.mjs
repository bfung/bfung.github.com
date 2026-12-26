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
// Hardcoded ?v=<semver> cache-bust queries in templates and the RUM
// init version must match package.json (see AGENTS.md Analytics).
{
  for (const file of walk(join(root, "src"), [".njk"])) {
    const text = readFileSync(file, "utf8");
    for (const m of text.matchAll(/\?v=(\d+\.\d+\.\d+)/g)) {
      if (m[1] !== pkg.version) {
        fail(
          rel(file),
          `hardcoded ?v=${m[1]} must equal package.json version ${pkg.version}`,
        );
      }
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
// (Email TLD must be alphabetic so plotly@2.35.3-style pins don't match.)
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

// Sitemap: every loc exists, and every built page is listed except the
// 404 page and the resume.html redirect stub.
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

if (failures.length) {
  console.error(`check-site: ${failures.length} failure(s)`);
  for (const f of failures) console.error(`  ✖ ${f}`);
  process.exit(1);
}
console.log(
  `check-site: OK (${htmlFiles.length} built pages, palette/version/PII/links/sitemap/_data schemas)`,
);
