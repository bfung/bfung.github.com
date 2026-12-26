# Benson Fung — personal site

Source for [bfung.github.io](https://bfung.github.io/), Benson Fung's
personal site: portfolio, resume, projects, and guides, plus nine
alternate layouts under `/vibe-redesign/` that render the same content
with independent color palettes.

Built with [Eleventy](https://www.11ty.dev/) from `src/` (content is
single-sourced in `src/_data/`). The built site is fully static and
works offline after the first visit: a service worker precaches every
page and asset (PWA manifest included), and all vendor assets are
self-hosted.

## Develop

- `npm install` — install dependencies
- `npm run dev` — local preview with hot reload
- `npm run build` — build to `docs/` (local output, never committed)
- `npm run check` — full gate: build, ESLint/Stylelint, html-validate,
  site invariants, and Prettier

Pushing to `master` deploys via GitHub Actions to the `gh-pages`
branch, which GitHub Pages serves. See `AGENTS.md` for the full
conventions.
