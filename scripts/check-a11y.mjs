// Accessibility check: axe-core over representative built pages in
// jsdom. jsdom has no layout engine, so layout-dependent rules (e.g.
// color contrast) come back "incomplete" rather than violations —
// this catches structural issues (heading order, labels, landmarks,
// alt text). CI runs it non-blocking; locally it exits non-zero on
// violations so findings are visible. Run after `npm run build`.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { JSDOM, VirtualConsole } from "jsdom";
import axe from "axe-core";

const root = new URL("..", import.meta.url).pathname;
const pages = [
  "docs/index.html",
  "docs/resume/index.html",
  "docs/projects/index.html",
  "docs/guides/index.html",
  "docs/fed-dot-plots/index.html",
  "docs/cve-by-quarter/index.html",
  "docs/familytreeme/index.html",
  "docs/vibe-redesign/tech-modern/index.html",
];

let violationCount = 0;
for (const page of pages) {
  const path = join(root, page);
  if (!existsSync(path)) {
    console.error(`${page}: missing — run \`npm run build\` first.`);
    process.exit(1);
  }
  // Swallow jsdom "not implemented" noise (canvas etc. — axe probes
  // APIs jsdom lacks; those rules report incomplete, not violations).
  const virtualConsole = new VirtualConsole();
  virtualConsole.on("jsdomError", () => {});
  const dom = new JSDOM(readFileSync(path, "utf8"), {
    url: "https://bfung.github.io/",
    runScripts: "outside-only",
    virtualConsole,
  });
  dom.window.eval(axe.source);
  const results = await dom.window.axe.run(dom.window.document, {
    resultTypes: ["violations"],
  });
  for (const violation of results.violations) {
    violationCount += violation.nodes.length;
    console.error(
      `${page}: [${violation.impact}] ${violation.id} — ${violation.help} (${violation.nodes.length} node(s))`,
    );
    for (const node of violation.nodes.slice(0, 3)) {
      console.error(`    ${node.target.join(" ")}: ${node.html.slice(0, 120)}`);
    }
  }
  dom.window.close();
}

if (violationCount) {
  console.error(`check-a11y: ${violationCount} violation node(s)`);
  process.exit(1);
}
console.log(
  `check-a11y: OK (${pages.length} representative pages, axe-core + jsdom)`,
);
