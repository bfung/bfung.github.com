import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

export default function (eleventyConfig) {
  // Fail the build on undefined template variables instead of silently
  // rendering empty strings — a typo'd data key should be a build error.
  eleventyConfig.setNunjucksEnvironmentOptions({
    throwOnUndefined: true,
    autoescape: true,
  });

  // Passthrough copy for assets (css, js, images). JS is copied by glob
  // (not the whole directory) so neither the Datadog RUM source map
  // (src/assets/js/rum-init.js.map) nor bundle sources (*.src.js, e.g.
  // rum-init.src.js) are published to GitHub Pages: the map is generated
  // by `npm run bundle:rum` and uploaded to Datadog with
  // `npm run upload:sourcemaps` instead, and only the bundled
  // rum-init.js ships.
  eleventyConfig.addPassthroughCopy("src/assets/css");
  eleventyConfig.addPassthroughCopy("src/assets/data");
  eleventyConfig.addPassthroughCopy("src/assets/img");
  // Enumerate JS files (rather than a *.js glob) so *.src.js bundle
  // sources are excluded while every other current/future .js ships.
  for (const file of readdirSync("src/assets/js")) {
    if (file.endsWith(".js") && !file.endsWith(".src.js")) {
      eleventyConfig.addPassthroughCopy(`src/assets/js/${file}`);
    }
  }

  // Self-hosted vendor assets: exact-pinned npm packages passthrough-
  // copied straight from node_modules, so no CDN is loaded at runtime
  // (the site must work fully offline after the first visit) and no
  // vendor blob is committed to the repo. D3 and Plotly keep their
  // browser globals (d3 / Plotly); Plotly is the gl3d partial bundle
  // (scatter3d + mesh3d + scatter, the only traces the Fed page uses).
  // The fonts are the latin/latin-ext variable woff2 files wired up in
  // src/assets/css/fonts.css. See AGENTS.md "Offline / PWA".
  const vendorFiles = {
    "node_modules/d3/dist/d3.min.js": "assets/js/vendor/d3.min.js",
    "node_modules/plotly.js-gl3d-dist-min/plotly-gl3d.min.js":
      "assets/js/vendor/plotly-gl3d.min.js",
    "node_modules/@fontsource-variable/inter/files/inter-latin-wght-normal.woff2":
      "assets/fonts/inter-latin-wght-normal.woff2",
    "node_modules/@fontsource-variable/inter/files/inter-latin-ext-wght-normal.woff2":
      "assets/fonts/inter-latin-ext-wght-normal.woff2",
    "node_modules/@fontsource-variable/outfit/files/outfit-latin-wght-normal.woff2":
      "assets/fonts/outfit-latin-wght-normal.woff2",
    "node_modules/@fontsource-variable/outfit/files/outfit-latin-ext-wght-normal.woff2":
      "assets/fonts/outfit-latin-ext-wght-normal.woff2",
  };
  eleventyConfig.addPassthroughCopy(vendorFiles);
  // Served URL -> source file, so cacheBust can hash vendor files too.
  const vendorSources = Object.fromEntries(
    Object.entries(vendorFiles).map(([src, dest]) => [`/${dest}`, src]),
  );

  // Passthrough copy for root-level files
  eleventyConfig.addPassthroughCopy({
    "src/robots.txt": "robots.txt",
    "src/.nojekyll": ".nojekyll",
    "src/manifest.webmanifest": "manifest.webmanifest",
  });

  // Sitemap entries, generated from the page collection so new pages
  // appear automatically. Templates opt out with
  // eleventyExcludeFromCollections (404, resume.html redirect stub, the
  // sitemap itself). Priority is by URL shape, preserving the values
  // the old hand-maintained list used; no lastmod (a build-date stamp
  // on every deploy would be dishonest to crawlers). Sorted by
  // priority, then URL, so output is deterministic.
  eleventyConfig.addCollection("sitemap", (collectionApi) =>
    collectionApi
      .getAll()
      .filter((item) => item.url && item.url.endsWith("/"))
      .map((item) => {
        const url = item.url;
        let priority = 0.6;
        if (url === "/") priority = 1.0;
        else if (url === "/resume/") priority = 0.8;
        else if (url === "/projects/" || url === "/guides/") priority = 0.7;
        else if (url.startsWith("/vibe-redesign/") && url !== "/vibe-redesign/")
          priority = 0.5;
        else if (url.startsWith("/guides/") && url.split("/").length > 4)
          priority = 0.5;
        return { url, priority: priority.toFixed(1) };
      })
      .sort(
        (a, b) =>
          b.priority - a.priority ||
          (a.url < b.url ? -1 : a.url > b.url ? 1 : 0),
      ),
  );

  // Build-time year for footer copyright lines (no client JS needed).
  eleventyConfig.addGlobalData("buildYear", new Date().getFullYear());

  // Zero-pad a number to two digits (e.g. 5 -> "05") for design stats/numbering.
  eleventyConfig.addFilter("pad2", (n) => String(n).padStart(2, "0"));

  // Cache-busting: append a short content hash to local asset URLs so
  // pushes are picked up immediately instead of serving stale cached copies.
  // A missing asset is a build error, not a silent unhashed URL: every
  // cacheBust use names a real file (vendor URLs resolve through
  // vendorSources above), so a read failure means a typo'd path that
  // would otherwise ship as a broken link.
  eleventyConfig.addFilter("cacheBust", (url) => {
    const path = String(url).split("?")[0];
    const file = vendorSources[path] || join("src", path.replace(/^\//, ""));
    let contents;
    try {
      contents = readFileSync(file);
    } catch (err) {
      throw new Error(
        `cacheBust: cannot read asset "${url}" (looked for ${file}): ${err.message}`,
        { cause: err },
      );
    }
    const hash = createHash("md5").update(contents).digest("hex").slice(0, 8);
    return `${url}?v=${hash}`;
  });

  return {
    dir: {
      input: "src",
      output: "docs",
      includes: "_includes",
    },
  };
}
