// Stylelint config: standard rules with the site's deliberate
// conventions carved out. Layout CSS lives in src/assets/css/layouts/
// and is linted as source; the few remaining inline <style> blocks in
// the built HTML (noscript fallbacks) are linted via postcss-html so
// they get the same checks as the .css files.
export default {
  extends: ["stylelint-config-standard"],
  rules: {
    // Notation/whitespace preferences the existing CSS does not follow;
    // enforcing them would be a mass reformat with no correctness gain.
    "alpha-value-notation": null,
    "at-rule-empty-line-before": null,
    "color-function-alias-notation": null,
    "color-function-notation": null,
    "color-hex-length": null,
    "comment-empty-line-before": null,
    "custom-property-empty-line-before": null,
    "declaration-empty-line-before": null,
    "font-family-name-quotes": null,
    "hue-degree-notation": null,
    "keyframe-selector-notation": null,
    "media-feature-range-notation": null,
    "number-max-precision": null,
    "rule-empty-line-before": null,
    "selector-attribute-quotes": null,
    // Chained :not(.a):not(.b) has higher specificity than the complex
    // :not(.a, .b) form; rewriting could change the cascade.
    "selector-not-notation": null,
    "selector-pseudo-element-colon-notation": null,
    "value-keyword-case": null,
    // Correctness rules beyond the standard set (all verified clean
    // when added, 2026-12-26). No referenceFiles for custom
    // properties: var() fallbacks are the architecture (layout CSS
    // references --palette-* tokens defined in palettes.css, loaded
    // after it), so only same-file definitions are checked.
    "no-unknown-custom-properties": true,
    "function-no-unknown": true,
    "no-unknown-animations": true,
    "unit-no-unknown": true,
    "color-no-invalid-hex": true,
    // shorthand-property-no-redundant-values stays enabled (it is in
    // the standard set): redundant shorthand values are dead bytes.
    // Cascade layers + per-palette token blocks intentionally restyle
    // the same selectors later in the file.
    "no-descending-specificity": null,
    // BEM-ish class names (block__element--modifier) plus plain kebab.
    "selector-class-pattern": [
      "^[a-z][a-z0-9]*(-[a-z0-9]+)*(__[a-z0-9]+(-[a-z0-9]+)*)?(--[a-z0-9]+(-[a-z0-9]+)*)?$",
      { message: "Expected class selector to be kebab-case / BEM" },
    ],
    // Vendor prefixes still required for these properties in Safari.
    "property-no-vendor-prefix": [
      true,
      {
        ignoreProperties: [
          "-webkit-text-size-adjust",
          "-webkit-font-smoothing",
          "-moz-osx-font-smoothing",
          "-webkit-backdrop-filter",
          "-webkit-mask-image",
          "-webkit-background-clip",
          "-webkit-user-select",
        ],
      },
    ],
    // `clip` is the visually-hidden fallback paired with clip-path.
    "property-no-deprecated": [true, { ignoreProperties: ["clip"] }],
  },
  overrides: [
    {
      files: ["docs/**/*.html"],
      customSyntax: "postcss-html",
      rules: {
        // Inline styles reference custom properties defined in the
        // external stylesheets, which Stylelint cannot see from the
        // HTML file alone.
        "no-unknown-custom-properties": null,
      },
    },
  ],
};
