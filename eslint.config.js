// ESLint flat config. Source JS is plain browser scripts (no bundler
// except the RUM init); inline <script> blocks in the built HTML are
// linted too via eslint-plugin-html, so template-embedded JS cannot
// drift unchecked.
import js from "@eslint/js";
import globals from "globals";
import html from "eslint-plugin-html";

export default [
  {
    ignores: [
      "docs/assets/**", // passthrough copies of src/assets, linted at source
      "src/assets/js/rum-init.js", // generated bundle (bundle:rum)
      "node_modules/**",
    ],
  },
  js.configs.recommended,
  {
    rules: {
      // catch (e) {} with an unused binding is an intentional pattern here.
      "no-unused-vars": ["error", { caughtErrors: "none" }],
    },
  },
  {
    // Browser scripts served as-is.
    files: ["src/assets/js/*.js"],
    ignores: ["src/assets/js/*.src.js"],
    languageOptions: {
      sourceType: "script",
      globals: {
        ...globals.browser,
        // Self-hosted vendor libraries (see eleventy.config.js).
        d3: "readonly",
        Plotly: "readonly",
        // familytreeme.js exposes a CommonJS export guard for Node tests.
        module: "readonly",
      },
    },
  },
  {
    // Bundled by esbuild (see bundle:rum); the only ES module in src.
    files: ["src/assets/js/*.src.js"],
    languageOptions: {
      sourceType: "module",
      globals: { ...globals.browser },
    },
  },
  {
    // Build/config/tooling code running in Node.
    files: ["eleventy.config.js", "*.config.js", "scripts/*.mjs"],
    languageOptions: {
      sourceType: "module",
      globals: { ...globals.node },
    },
  },
  {
    // Inline scripts in the built pages (docs/ is generated; lint the
    // output so what ships is what was checked).
    files: ["docs/**/*.html"],
    plugins: { html },
    languageOptions: {
      sourceType: "script",
      globals: {
        ...globals.browser,
        d3: "readonly",
        Plotly: "readonly",
      },
    },
  },
];
