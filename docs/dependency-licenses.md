# Dependency license review

Business Calendar is released under the [MIT License](../LICENSE). Before choosing MIT, the licenses of all
production dependencies were reviewed. Version 0.2.0 added the server of the optional server mode; its dependencies
were reviewed in the same way.

## Web client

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

## Server (container image)

The server (`server/`) runs in the container image in both modes. Its direct dependencies are Fastify,
@fastify/static, @fastify/rate-limit, openid-client, jose and zod; SQLite is the `node:sqlite` module built into
Node.js, so there are no native add-ons. Version 0.6.0 added @fastify/rate-limit (MIT) for the suite bar's routes;
the only new package it brings is ip-address (MIT).

| License | Packages | Compatible with MIT distribution |
|---|---|---|
| MIT | fastify and its @fastify/* packages (accept-negotiator, ajv-compiler, deepmerge, error, fast-json-stringify-compiler, forwarded, merge-json-schemas, proxy-addr, rate-limit, send, static), openid-client, oauth4webapi, jose, zod, pino and its packages, ajv, ajv-formats, avvio, find-my-way, ip-address and the other small packages Fastify uses (cookie, content-disposition, http-errors, mime, rfdc and others) | Yes |
| ISC | fastq, semver, split2, inherits, setprototypeof, picocolors | Yes (permissive, MIT-equivalent) |
| BSD-3-Clause | fast-uri, light-my-request, secure-json-parse | Yes (keep the notice) |
| BlueOak-1.0.0 | glob, minimatch, path-scurry, lru-cache, minipass, @isaacs/nonrecursive-glob-match (used by @fastify/static) | Yes (permissive, MIT-equivalent) |

`npm run licenses` also lists TypeScript (Apache-2.0) among the production packages, because npm marks it as an
optional peer of Vue. It is only used to build and check the server and is not in the image or the site.

pdf-lib 1.17.1 has had no new release since 2022. It is feature-complete for this use (standard fonts and simple
vector drawing), has no known vulnerabilities (`npm audit` runs in CI) and draws only text that the application
stores itself.

The check is automated: `npm run licenses` (run in CI) lists every production package from `package-lock.json` and
fails if a license is not on the allow list in [scripts/check-licenses.mjs](../scripts/check-licenses.mjs): MIT,
MIT-0, ISC, BSD-2-Clause, BSD-3-Clause, Zlib, Apache-2.0, 0BSD, BlueOak-1.0.0, CC0-1.0, Unlicense.

The PDF export uses the standard PDF fonts (Helvetica), which are referenced by name and not embedded, so no font
license applies. The logo in `public/favicon.svg` and `src/assets/logo.svg` was drawn for this project.

Last reviewed for v0.7.2 (113 packages checked; no new dependencies).
