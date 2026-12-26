// Minify the built CSS in docs/assets/css/ in place, after Eleventy
// has passthrough-copied it and before scripts/build-sw.mjs hashes
// the precache (`npm run build` chains all three). Source CSS in
// src/assets/css/ stays hand-formatted and readable; only the shipped
// output is minified. No CSS source maps: they would be 2-2.6x the
// minified CSS, the source is public, and `npm run dev` serves the
// unminified CSS anyway.
//
// No esbuild `target` is set, so esbuild does no syntax lowering —
// @layer, oklch(), color-mix(), light-dark() etc. pass through
// verbatim. Note esbuild minifies custom-property values as token
// streams; that is safe for the current values (colors, font stacks,
// timing functions) but a future string-valued custom property whose
// whitespace is significant would need care.
//
// esbuild reports CSS parse problems as warnings, not errors, and
// still emits output. Any warning is fatal here: the minifier doubles
// as a validator (it catches e.g. the stray-`}` failure mode in
// AGENTS.md), and a silent unminified fallback would mask exactly
// that class of bug. CI's check job runs before deploy, so failing
// the build is safe.
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { transform } from "esbuild";

const root = new URL("..", import.meta.url).pathname;
const cssDir = join(root, "docs", "assets", "css");

if (!existsSync(cssDir)) {
  console.error("docs/assets/css missing — run Eleventy first.");
  process.exit(1);
}

function walk(dir) {
  const out = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walk(path));
    else if (entry.name.endsWith(".css")) out.push(path);
  }
  return out;
}

const files = walk(cssDir).sort();
let before = 0;
let after = 0;
let failed = false;

for (const file of files) {
  const source = readFileSync(file, "utf8");
  const result = await transform(source, { loader: "css", minify: true });
  if (result.warnings.length) {
    failed = true;
    for (const warning of result.warnings) {
      console.error(
        `minify-css: ${relative(root, file).split(sep).join("/")}: ` +
          warning.text,
      );
    }
    continue;
  }
  before += Buffer.byteLength(source);
  after += Buffer.byteLength(result.code);
  writeFileSync(file, result.code);
}

if (failed) {
  console.error("minify-css: esbuild warnings treated as errors; aborting.");
  process.exit(1);
}

console.log(
  `minify-css: ${files.length} files, ${before} -> ${after} bytes ` +
    `(-${((1 - after / before) * 100).toFixed(1)}%)`,
);
