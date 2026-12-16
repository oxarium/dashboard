# Oxarium dashboard

The web console of Oxarium: a static single-page app (SvelteKit, Svelte 5, TypeScript) that talks
only to the control plane's public API. Interface languages: Indonesian (default) and English.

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

Not chosen yet. Until a `LICENSE` file is added, no licence is granted.
