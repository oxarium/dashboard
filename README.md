# Dashboard

Web dashboard for the control plane. A static single-page app (SvelteKit, Svelte 5, TypeScript)
that talks only to the control plane API described in [`../contract/openapi.yaml`](../contract/openapi.yaml).

Interface language: Indonesian (default) and English.

## Requirements

- Node.js 24 and npm 11 (`engine-strict` is on)
- Install with `npm ci`. Install scripts are disabled (`.npmrc`: `ignore-scripts=true`).

## Run with the in-browser mock (no backend needed)

```sh
npm ci
npm run dev:mock          # http://localhost:5180
```

The mock implements every endpoint of the contract in the browser (`src/lib/mock`). It only exists
in dev/mock builds: production builds replace it with a stub, and `scripts/postbuild.mjs` fails the
build if any mock code is found in `build/`.

- `http://localhost:5180/?mock=reset` starts empty: you go through setup with the token
  `mock-setup-token`, then set up two-step verification (owners must have it).
- `http://localhost:5180/?mock=demo` loads sample data, signed in as Rani (owner and operator).
  All demo accounts use the password `password1234`:
  - `rani@example.com`: owner, operator, two-step verification on. TOTP secret
    `JBSWY3DPEHPK3PXPJBSWY3DP` (`DEMO_TOTP_SECRET`), recovery codes `demo-rec1-0001`, `demo-rec2-0002`.
  - `dimas@example.com`: admin and operator without two-step verification, to see the
    `mfa_setup_required` flow.
  - `sari@example.com`: developer.
- Simulated latency is 60–180 ms (set `sessionStorage['oxarium-mock-latency']` to a number of ms to change it).

The mock also simulates the fleet (Servers area): eight servers in four pools, one of them down,
system workloads (one that cannot be placed), basic scheduling (one replica per server, least
allocated first, make-before-break on drains and spec changes) and instance lifecycles.

- A join command makes a new server join about 3 s later. Set
  `sessionStorage['oxarium-mock-autojoin'] = '0'` to keep tokens unused.
- `window.oxariumMock.node('compute-2', 'down')` stops a server's heartbeats (`'suspect'` makes it
  late, `'up'` brings it back). Its instances become lost and are replaced elsewhere.
- `sessionStorage['oxarium-mock-require-mfa'] = '0'` turns off the two-step requirement.

Managed databases are simulated too: Storefront production (paid, point-in-time restore, sample
tables), a sleeping preview, a failed one (`unschedulable`) and environments without one. A small
fake SQL engine answers the console and fails like Postgres (SQLSTATE and position). Creating takes
about 2 s; restore, move and tier change 3 s.

- `window.oxariumMock.node('db-paid-1', 'down')` fails the databases on that server (and `'up'`).
- `sessionStorage['oxarium-mock-db-sleep-s']` sets how long a free database idles before it sleeps
  (default 90).
- `sessionStorage['oxarium-mock-databases'] = '0'` hides the `databases` feature.

Compute, Auth, Billing, Ledgers and Analytics are simulated as well (see _Pillars ahead of the contract_):
Storefront has everything, Checkout a failed production deploy and three bank transfers to review,
Billing API nothing at all. A deployment walks its stages in about 23 s.

- `sessionStorage['oxarium-mock-pillars'] = '0'` hides those features: what a real server shows
  today.

## Run against the backend

Start the backend on `http://localhost:8480`, then:

```sh
npm run dev               # http://localhost:5180, proxies /v1 and /healthz to :8480
```

The dev server proxies the API, so the browser sees one origin and the session cookie works as in
production. Use `API_PROXY_TARGET=http://host:port npm run dev` for another backend address. If the
backend checks `Origin`, allow `http://localhost:5180` (and `http://localhost:4180` for preview).

## Scripts

| Script                     | What it does                                                    |
| -------------------------- | --------------------------------------------------------------- |
| `npm run dev` / `dev:mock` | Dev server on port 5180 (backend proxy / mock)                  |
| `npm run build`            | Production build to `build/`, CSP written into `build/_headers` |
| `npm run build:mock`       | Mock build to `build-mock/` (for e2e tests; never deploy it)    |
| `npm run preview`          | Serves the build on port 4180                                   |
| `npm run check`            | `svelte-check`, fails on warnings                               |
| `npm run lint` / `format`  | Prettier and ESLint                                             |
| `npm test`                 | Unit tests (Vitest)                                             |
| `npm run test:e2e`         | Playwright tests against `build-mock` (run `build:mock` first)  |
| `npm run gen:api`          | Regenerates `src/lib/api/schema.d.ts` from the contract         |
| `npm run size`             | JS/CSS per route, gzip (after a build)                          |

## Configuration (build time)

| Variable          | Meaning                                                                                 |
| ----------------- | --------------------------------------------------------------------------------------- |
| `PUBLIC_API_URL`  | Origin of the API, e.g. `https://api.example.com`. Empty: same origin as the dashboard. |
| `PUBLIC_API_MOCK` | `1` builds with the in-browser mock (development only).                                 |

Both are inlined at build time. `PUBLIC_API_URL` is also added to the CSP `connect-src`.

## Servers area (operators)

Shown only when `/v1/meta` lists the `fleet` feature and the account is an operator
(`Account.operator`); everyone else gets a 404 for `/servers/*`, as from the API. The pages are
lazy-loaded route chunks.

- Overview (`/servers`), servers (`/servers/nodes`, filters in the URL), server detail with
  cordon, drain and remove, add server (`/servers/add?pool=…`), system workloads, operators and the
  instance audit log (`/v1/admin/audit`).
- Lists poll only while the tab is visible: servers and workloads every 5 s, the overview every 10 s.

## Navigation

A project is organised around the five pillars. Its sidebar is always Overview, Compute, Database,
Auth, Billing, Analytics, Variables, Settings (`features/shell/nav.ts`). Compute, Database and
Variables belong to an environment (`…/env/<env>/…`); the environment switcher in the header is
always visible and keeps the page when it changes (`features/shell/current-env.svelte.ts`: the
URL's environment, else the one used last in this project, else production).

A pillar the server does not list in `/v1/meta` `features` shows one line and the server's version
(`PillarUnavailable.svelte`): no numbers, no tour. Members, tokens, approvals, audit and the
Workspace DB stay with the workspace; Servers with operators. Ctrl-K opens the command palette
with the same entries.

## Pillars ahead of the contract

| Pillar           | Built against                           | Client                                               |
| ---------------- | --------------------------------------- | ---------------------------------------------------- |
| Compute          | `contract` branch `iteration-4` (draft) | `draftApi`, typed by `src/lib/api/schema-draft.d.ts` |
| Auth, webhooks   | `iteration-5` (`auth.md`)               | same                                                 |
| Billing, Ledgers | `iteration-6` (`billing.md`)            | same                                                 |
| Analytics        | `iteration-7` (`insights.md`)           | same                                                 |

`npm run gen:api:draft` generates the draft types from the newest draft branch, which contains
the earlier ones.

Project settings has a Deploys card (deploy settings; with the `github` feature, the repository
whose pushes deploy the project) and a Private registries card (pull sign-ins, write-only).
Installing the GitHub App leaves the dashboard and returns on `/github/setup`, which sends the
installation and GitHub's one-time `state` to the API; the API reads the workspace from the
state, and the dashboard goes there. The mock plays GitHub's part and comes straight back.

Auth: a user has a page (`auth/users/[user]`: attribute values, the projects they use, ban,
delete); attributes carry a default and limits by type, and the same rules
(`features/enduser/values.ts`) check a value in the forms and in the mock; the users list filters
by one attribute's value; the page also shows what the person has access to (entitlements,
granted or revoked by hand with a reason) and their balance in every ledger the project can use.

Billing: payment connections are per provider and mode (`test` for preview environments, `live`
for production); a project without connections of its own uses the workspace's, set on the
workspace's Billing page next to revenue by project. A payment opens with its timeline, proof
and what the project's backend was told; a refund made at the provider is recorded on it.
Products are named by a key the project's code uses. Subscriptions list soonest to end first.

Ledgers (workspace): balances in a unit of the workspace's choosing, entries that never change,
adjustments by hand under an idempotency key (`features/ledger/`).

Analytics follows the selected environment; settings (on/off, time zone, paths left out, erase)
are in the page header for admins.

Each is called only when `/v1/meta` lists its feature (`compute`, `auth`, `billing`, `ledger`,
`analytics`),
which today only the mock does. `src/lib/api/schema.d.ts` is still generated from the contract's `main`.

Charts (`components/charts/`): one measure over time is `AreaChart` (crosshair that snaps to the
nearest point, arrow keys, the same numbers as a table); parts compared with each other are
`RankedBars`. One series colour (`--chart-1`), checked for both themes.

## Databases

Shown when `/v1/meta` lists the `databases` feature. See
[`../contract/database.md`](../contract/database.md).

- Each environment has `…/env/<env>/database` with Overview, Tables, SQL, Backups and Settings; the
  Workspace DB has the same at `/w/<ws>/database` and its access grants in workspace settings.
  Operators get `/servers/databases` (filters in the URL, change tier, move) and the databases of a
  server on its page.
- What a role may do is computed per environment (`features/databases/permissions.ts`, the
  contract's table); refused buttons stay visible with the reason. The Workspace DB counts as
  production. The API decides in the end.
- A database page polls every 5 s only while the database is changing state and the tab is visible.
- `DATABASE_URL` and `DATABASE_MIGRATION_URL` (`WORKSPACE_DATABASE_URL`) are managed: locked in the
  variables list and refused as keys in the editor.

## Imports

`…/p/<project>/imports` (`features/imports/`, contract `migration.md`, typed by the draft schema):
start an import from Supabase (connection string) and/or Vercel (token and project), follow it
(polled every 2 s while it moves, 5 s while the cutover waits for approval, and once more when a
ready import is due to expire), read the report (row counts, extensions, row level security
policies not carried over, users and unsupported sign-in providers, variables, domains,
verification) and ask for the cutover, which is always held for approval; owners and admins
approve it on the page or in Approvals.

The mock plays scenarios chosen by what is typed (see `src/lib/mock/imports.ts`): a host with
`unreachable`, password `wrong`, database `broken`, `rows_mismatch` or `interrupted`, a Vercel
token starting with `refused`, project `missing`. `sessionStorage['oxarium-mock-import-expiry-s']`
sets how long a ready import waits before it expires (default 7 days).

## Bundle size

`npm run build && npm run size` prints the JavaScript each route loads. The app shell (entry, root
and `(app)` layouts) must stay at or below **100 KB gzip**; every route node and every chunk it
imports adds a few hundred bytes of preload metadata to the shell's entry. Therefore:

- `cn()` merges classes with tailwind-merge's engine and a table of only the class groups the
  classes in `src/` use (`src/lib/tw-merge.ts`, generated by `npm run gen:tw`; 137 of 388 groups,
  3 KB less). `npm run lint` fails when a class of a new kind was added and the table was not
  regenerated; `utils.spec.ts` compares it with the full library.
- The API client is `request()` in `api/client.ts` (0.6 KB) with openapi-fetch's types, not its
  runtime (2.9 KB): the app uses none of its serialisers, parsers or middleware chain.
- `vite.config.ts` keeps the messages the shell uses in one chunk (`shellMessages`); otherwise
  Paraglide's one-module-per-message output splits into dozens of tiny chunks.
- The icons of the shell come from one generated module (`features/shell/nav-icons.ts`,
  `node scripts/nav-icons.mjs`): one lucide import per icon costs about 0.3 KB each in the shell.
- A database page is one route (`database/[[tab=dbtab]]`, matcher in `src/params.ts`). Its
  sections after the overview load on demand (`DatabaseTab.svelte`), asked for when the tab is
  hovered, touched or focused.
- Shell code stays free of feature code: database query keys and enumerations live in
  `features/databases/`, not in `#lib/api/keys.js` or `#lib/api/types.js`.
- `bind:group` and `bind:value` on a native `<select>` pull extra Svelte runtime into the chunk the
  shell loads; the database forms use `checked`/`selected` with change handlers instead.

## Speed

`npm run build:mock && npm run speed` loads Today, Compute, Database and Billing cold in Chromium
with DevTools' "Slow 4G", a 4x slower CPU and a phone-sized screen, and prints the median time to
first paint, to content and to interactive (`scripts/speed.mjs`; `SPEED_TRACE=1` lists every
request, long task and layout shift). What keeps those times short, each with a test in
`e2e/speed.e2e.ts`:

- The build has a `.br` and a `.gz` copy of every text file (`precompress` in `vite.config.ts`).
  The backend sends those and never compresses by itself; without them the code travels at
  three times the size.
- `preload.js` asks for the layouts and the page of the address as soon as the page shell
  arrives (`scripts/postbuild.mjs` writes the list). SvelteKit's shell preloads only the app's
  entry, so the route's code used to start two round trips later.
- The root `load` asks who you are and, on a project screen, for the project and its
  environments, together with its own request. The layouts below find the answers; each used to
  ask one round trip after the other.
- A page with tabs loads the sections after the first on demand (`Lazy.svelte`), and starts when
  the pointer, a finger or the focus reaches the tab. A link that takes the keyboard focus
  preloads its page, as SvelteKit does for the pointer.
- A list that waits for data holds its room (`RowsSkeleton`). Today draws "Needs you" once,
  when every source of it has answered.

## Two-step verification requirement

Owners, admins and operators must turn on two-step verification (`Account.mfa_required`). Until
they do, reads work and changes get `403 mfa_setup_required`. The dashboard:

- sends them to Account → Security once per tab session, with the setup already started and a
  `next` to go back to (`sessionStorage['oxarium-mfa-prompted']` remembers that it did);
- shows a short notice bar while browsing;
- opens the setup in a dialog when a change is refused, keeping what was typed; after setup, the
  user submits again.

After the initial setup, the new owner goes straight to the setup, then to their workspace.

## Deploy to Cloudflare (Workers Static Assets)

```sh
PUBLIC_API_URL=https://api.example.com npm run build
npx wrangler deploy
```

`wrangler.jsonc` serves `./build` as static assets with SPA fallback; there are no bindings and no
Worker code. Security headers come from `build/_headers` (generated from `static/_headers`).

With a separate API origin the API must allow the dashboard origin for credentialed CORS, and the
session cookie (`SameSite=Lax`) only flows if dashboard and API are on the same site, e.g.
`app.example.com` and `api.example.com`.

## Self-host (served by the backend or any web server)

```sh
npm run build             # PUBLIC_API_URL empty: same origin
```

Serve `build/` with:

- unknown paths falling back to `build/index.html` (SPA),
- the headers from `build/_headers` (CSP, `X-Content-Type-Options`, `Referrer-Policy`,
  `Permissions-Policy`, `Cross-Origin-Opener-Policy`, `X-Frame-Options`),
- `Cache-Control: public, max-age=31536000, immutable` for `/_app/immutable/*`, `no-cache` for the rest.

`node scripts/serve.mjs build 4181` does exactly this and is a reference for other servers.

## Layout

```
src/lib/api/          typed client (openapi-fetch types, own request function), error mapping, query keys
src/lib/features/     one folder per domain: API calls + feature components
src/lib/components/   app shell, shared components, shadcn-svelte primitives (ui/)
src/lib/mock/         in-browser API mock (dev only)
src/routes/           pages; (app) is the signed-in area
messages/             translations (id, en)
e2e/                  Playwright tests against the mock build
e2e-integration/      Playwright tests against the real backend (scripts/integration.sh)
scripts/              postbuild checks, bundle report, static server, font subsetting
```

See [SECURITY.md](./SECURITY.md) for the security controls and the dependency review.
