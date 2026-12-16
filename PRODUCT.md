# Product

<!-- impeccable:product-schema 1 -->

Sources: contract `docs/prd.md` (owner, 2026-12-11), contract `docs/design/DIRECTION.md` (v3, owner, 2026-12-15), `dashboard/CLAUDE.md` (owner) and the owner's order of 2026-12-16 (briefs order 34). Written by an agent from those documents, not from an interview; the lead is asked to confirm.

## Platform

web

## Users

- **Primary:** Indonesian founders running several SaaS products at once, software houses and agencies building client apps, and indie developers who deploy from a prompt. They pay in Rupiah and often work through an AI agent (Claude Code, Cursor, Codex).
- **Agents** are users too: they create preview environments, run migrations and ask the owner to approve production deploys. Every screen has an API and MCP twin.
- **Operators** (the people running an Oxarium install or the hosted cloud) use the admin console: customers, money, infrastructure.
- Situation: a quick check between other work. The console must answer, in one glance, "Is it alive? What changed? What needs me?" (approvals, failures, bills).

## Product Purpose

Oxarium is one small server running an app's whole backend: hosting, managed Postgres, central sign-in, billing and analytics, in one workspace that a person and an AI agent operate together. The console is where people create workspaces and projects, see whether their apps are alive, approve what agents want to do, and handle money. Success: a template reaches production with sign-in and checkout in 15 minutes or less, and an idle project costs close to nothing.

## Positioning

- **The workspace is a portfolio.** End users, balances and payment setup are shared by every project in it, with combined analytics.
- **Local payments, orchestrated.** QRIS, virtual accounts, e-wallets and manual transfer through the customer's own Midtrans, Xendit or Stripe.
- **Safe by default.** The database is never reachable from the internet and has no RLS; all data access goes through the backend.
- **One-prompt migration** from Vercel and Supabase, an Indonesian region and Rupiah invoices.
- Open source for self-host; the paid cloud sells convenience. The whole platform runs on one 1 GB server.

## Operating Context

- **Cloud first:** sign in with GitHub, Google or an email link, then a list of workspaces, a workspace created with a plan, and the workspace home. Self-host is the same console with the cloud-only parts (sign-up, plans) absent.
- Hierarchy: workspace → project → environment (production, previews).
- Five pillars: Auth, Billing, Compute, Database, Analytics. No object storage of its own (backups go to Cloudflare R2).
- People arrive from a Telegram notice, from an agent's approval request, or from the CLI (`oxa`).

## Capabilities and Constraints

- SvelteKit console with a mock API for development; every view is also an API and MCP call.
- Languages: Indonesian (base) and English, kept in step.
- Roles: viewer, developer, admin, owner per workspace; operators for the admin console.
- Speed rules: actions answer in under 100 ms locally, results in under 400 ms; skeletons only after 150–300 ms; no layout shift; animations of 200 ms or less and none on frequent actions.
- Undecided (owner asked on 2026-12-16): the primary colour, the reference's warm accent or the earlier blue. Both stay available as one token.

## Brand Commitments

- Name: **Oxarium**, after a sealed jar where a small ecosystem lives on its own.
- Voice: plain, warm and empathetic (empathy copy), sentence case, no taglines or helper sentences under titles. A group title replaces a helper sentence.
- Owner's rules (dashboard/CLAUDE.md): simple like Linear or Apple Notes; group everything (titled sidebar groups with icons, one card per concern, destructive actions in one last group); one colour, one meaning; state colours (alive, waiting, broken) always with a word.
- Binding reference (owner, 2026-12-16): `briefs/refs/owner-console-reference-2026-12-16.webp`, another product's console. Take its look and structure, not its brand, names or copy.

## Evidence on Hand

- Real product facts: the contract repo (openapi.yaml and the pillar documents).
- The demo install and its sample workspace; the mock API's data is made up and must never be presented as real customers.
- Absent: testimonials, customer logos, published pricing beyond the plan table in platform-billing.md. Do not invent them.

## Product Principles

1. Answer "alive? changed? needs me?" before anything else.
2. People and agents share the same truth: nothing only the console can do.
3. Safe and honest: never show made-up numbers; say plainly what failed and what to do.
4. Small and fast: the console respects the 1 GB server and the person's time.
5. Indonesian first, English equal.

## Accessibility & Inclusion

WCAG 2.2 AA: text contrast 4.5:1 (3:1 for large text), visible focus on everything, keyboard everywhere, no meaning by colour alone, reduced motion respected, reflow at 320 px.
