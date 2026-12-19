# Oxarium dashboard

[![ci](https://github.com/oxarium/dashboard/actions/workflows/ci.yml/badge.svg)](https://github.com/oxarium/dashboard/actions/workflows/ci.yml)

The web console of Oxarium: a static single-page app (SvelteKit, Svelte 5, TypeScript) that talks
only to the control plane's public API. Interface languages: Indonesian (default) and English.

**Status:** early development, version 0.1, with no release yet. APIs, configuration and the
self-host layout may still change before 1.0.

Using Oxarium? Start at **[oxarium/oxarium](https://github.com/oxarium/oxarium)**: installation, documentation and issues.

## Develop

Requires Node.js 24 and npm 11. Install scripts are disabled (`.npmrc`).

```sh
npm ci
npm run dev:mock                   # http://localhost:5180 with an in-browser mock of the API
npm run dev                        # http://localhost:5180, proxies the API to a backend on :8480
```

## Test and build

```sh
npm run check && npm run lint      # svelte-check, Prettier, ESLint
npm test                           # unit tests (Vitest)
npm run build:mock && npm run test:e2e   # Playwright against the mock build
npm run build                      # production build in build/, with its CSP in build/_headers
```

`PUBLIC_API_URL` (build time) sets the API origin; empty means the same origin. `build/` can be
served by the backend or any web server that falls back to `index.html` and sends the headers in
`build/_headers`; `node scripts/serve.mjs build 4181` is a reference.

## Licence

[GNU Affero General Public License v3.0 only](LICENSE) (`AGPL-3.0-only`). If you run a modified
version as a network service, its users must be able to get its source. Contributions: see
[CONTRIBUTING.md](CONTRIBUTING.md).

The fonts in `static/fonts/` are under the SIL Open Font License 1.1 (licence files beside them);
the page art in `static/art/` is public domain (sources in `scripts/art/README.md`).
