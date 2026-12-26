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

  // Passthrough copy for root-level files
  eleventyConfig.addPassthroughCopy({
    "src/robots.txt": "robots.txt",
    "src/.nojekyll": ".nojekyll",
  });

  // Cache-busting: append a short content hash to local asset URLs so
  // pushes are picked up immediately instead of serving stale cached copies.
  // Zero-pad a number to two digits (e.g. 5 -> "05") for design stats/numbering.
  eleventyConfig.addFilter("pad2", (n) => String(n).padStart(2, "0"));

  eleventyConfig.addFilter("cacheBust", (url) => {
    try {
      const file = join("src", String(url).replace(/^\//, "").split("?")[0]);
      const hash = createHash("md5")
        .update(readFileSync(file))
        .digest("hex")
        .slice(0, 8);
      return `${url}?v=${hash}`;
    } catch {
      return url;
    }
  });

  return {
    dir: {
      input: "src",
      output: "docs",
      includes: "_includes",
    },
  };
}
