# Dependency license review

Business Calendar is released under the [MIT License](../LICENSE). Before choosing MIT, the licenses of all
production dependencies were reviewed.

| License | Packages | Compatible with MIT distribution |
|---|---|---|
| MIT | 23 (vue and its @vue/* packages, pdf-lib, @pdf-lib/standard-fonts, @pdf-lib/upng, and the packages of Vue's template compiler: @babel/parser, @babel/types, @babel/helper-string-parser, @babel/helper-validator-identifier, @jridgewell/sourcemap-codec, magic-string, estree-walker, nanoid, postcss, csstype) | Yes |
| ISC | 2 (@lucide/vue, picocolors) | Yes (permissive, MIT-equivalent) |
| BSD-2-Clause | 1 (entities) | Yes (keep the notice) |
| BSD-3-Clause | 1 (source-map-js) | Yes (keep the notice) |
| MIT AND Zlib | 1 (pako, used by pdf-lib for compression) | Yes (both permissive; keep the notices) |
| 0BSD | 1 (tslib) | Yes (public-domain equivalent) |

There are no copyleft (GPL, LGPL, AGPL, MPL) or unknown licenses among the production dependencies. The packages of
Vue's template compiler are installed with Vue but are only used at build time; the built application contains the
Vue runtime, the Lucide icons used, pdf-lib with its font metrics and pako. Development-only tools (Vite, Vitest,
ESLint, Vue Test Utils, jsdom, fake-indexeddb, Playwright) are not distributed.

pdf-lib 1.17.1 has had no new release since 2022. It is feature-complete for this use (standard fonts and simple
vector drawing), has no known vulnerabilities (`npm audit` runs in CI) and draws only text that the application
stores itself.

The check is automated: `npm run licenses` (run in CI) lists every production package from `package-lock.json` and
fails if a license is not on the allow list in [scripts/check-licenses.mjs](../scripts/check-licenses.mjs): MIT,
MIT-0, ISC, BSD-2-Clause, BSD-3-Clause, Zlib, Apache-2.0, 0BSD, BlueOak-1.0.0, CC0-1.0, Unlicense.

The PDF export uses the standard PDF fonts (Helvetica), which are referenced by name and not embedded, so no font
license applies. The logo in `public/favicon.svg` and `src/assets/logo.svg` was drawn for this project.

Last reviewed for v0.1.0.
