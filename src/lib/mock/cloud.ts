/**
 * The cloud edition as the contract describes it (auth.md "Console accounts in the cloud
 * edition", platform-billing.md "Plans" and "Prepaid plans"): sign in or up with GitHub, Google
 * or an emailed link, and a workspace created on a plan, a paid one paid first.
 *
 * `?mock=cloud` loads it. What a browser `fetch` cannot stand in for (the provider's pages, the
 * mail, the checkout page) is played by `./index.ts`: a press on those links lands where the
 * real ones return to.
 */
import type { Currency, PlatformCheckout, PlatformPlanName } from '#lib/features/platform/api.js';
import {
	accountView,
	audit,
	EMAIL,
	fail,
	json,
	requireRole,
	startSession,
	str,
	validate,
	workspaceById,
	type Ctx,
	type Handler
} from './context';
import { randomToken, uuid, type MockAccount, type MockDb } from './db';
import { CHECKOUT_ORIGIN, newCheckout } from './pay';
import {
	applyUpgrade,
	currencyOf,
	offeredPlans,
	planNameOf,
	plansOf,
	recordPayment,
	startPlan
} from './platform';

const HOUR = 3_600_000;
/** auth.md: a link lives 15 minutes and works once. */
export const LINK_MINUTES = 15;
/** platform-billing.md: a workspace not paid 72 hours after it was created is deleted. */
const UNPAID_HOURS = 72;

export const isCloud = (db: MockDb) => db.cloud !== undefined;

/** The path a sign-in may return to: on the console, or the start. */
export function safeReturn(value: unknown): string {
	return typeof value === 'string' &&
		value.length <= 512 &&
		value.startsWith('/') &&
		!value.startsWith('//') &&
		!value.startsWith('/\\')
		? value
		: '/';
}

function accountFor(ctx: Ctx, email: string, name: string, method: string) {
	const known = ctx.db.accounts.find((a) => a.email === email);
	if (known) return { account: known, created: false };
	const account: MockAccount = {
		id: uuid(),
		email,
		name: name || email.split('@')[0],
		// No password: signing in with one fails like a wrong password.
		password: '',
		created_at: new Date().toISOString(),
		mfa_enabled: false,
		totp_secret: null,
		totp_pending: null,
		recovery_codes: []
	};
	ctx.db.accounts.push(account);
	audit(
		ctx,
		null,
		'account.created',
		{ type: 'account', id: account.id, name: account.email },
		{
			metadata: { method }
		}
	);
	return { account, created: true };
}

// ------------------------------------------------------------------ GitHub and Google

/** Who the provider says is signing in, or why it fails (`sessionStorage['oxarium-mock-oauth']`). */
const OAUTH_ERRORS = ['oauth_denied', 'oauth_failed', 'email_unverified', 'signups_closed'];
const OAUTH_PEOPLE: Record<string, [email: string, name: string]> = {
	github: ['rani@example.com', 'Rani Wijaya'],
	google: ['putri@example.com', 'Putri Maharani']
};

/**
 * The provider's round trip in one step: where the callback sends the browser. A test names
 * another identity (an email address) or a failure code in `sessionStorage['oxarium-mock-oauth']`.
 */
export function oauthReturn(db: MockDb, provider: string, returnTo: string | null): string {
	const said = sessionStorage.getItem('oxarium-mock-oauth') ?? '';
	if (!isCloud(db) || !(provider in OAUTH_PEOPLE)) return '/login#error=oauth_failed';
	if (OAUTH_ERRORS.includes(said)) return `/login#error=${said}`;
	const [email, name] = EMAIL.test(said) ? [said, ''] : OAUTH_PEOPLE[provider];
	// The callback is a page the browser opens, not a call of the console: a bare request.
	const ctx = {
		db,
		principal: null,
		req: new Request(window.location.origin),
		url: new URL(window.location.origin),
		params: {},
		body: {}
	} satisfies Ctx;
	const { account } = accountFor(ctx, email, name, provider);
	if (account.mfa_enabled) {
		const ticket = randomToken(32);
		db.mfa_tickets.push({ ticket, account_id: account.id, expires_at: Date.now() + 5 * 60_000 });
		return `/login/mfa#mfa_ticket=${ticket}`;
	}
	startSession(ctx, account);
	return safeReturn(returnTo);
}

// ------------------------------------------------------------------ checkout

/** The first period of a plan, in the workspace's currency. */
function checkoutFor(db: MockDb, workspaceId: string, plan: PlatformPlanName): PlatformCheckout {
	const currency = currencyOf(db, workspaceId);
	const price = plansOf(db).find((p) => p.plan === plan)!;
	return newCheckout('creation', plan, price.prices[currency], currency);
}

/** A workspace created on a paid plan waits for its first payment. */
export function awaitPayment(db: MockDb, workspaceId: string, plan: PlatformPlanName) {
	const checkout = checkoutFor(db, workspaceId, plan);
	db.cloud!.unpaid[workspaceId] = { plan, checkout, created_at: Date.now() };
	return checkout;
}

/** The open first payment asked for again (its currency changed); the 72 hours keep counting. */
export function reissueCheckout(db: MockDb, workspaceId: string): void {
	const entry = db.cloud?.unpaid[workspaceId];
	if (entry) entry.checkout = checkoutFor(db, workspaceId, entry.plan);
}

/** A workspace's first platform payment is in: its currency is fixed (owners; "Currencies"). */
export const hasPaid = (db: MockDb, workspaceId: string) =>
	db.cloud?.paid?.includes(workspaceId) ?? false;

/** The checkout a workspace has open: its first payment, or an upgrade's difference. */
function openCheckout(db: MockDb, workspaceId: string) {
	return (
		db.cloud?.unpaid[workspaceId] ??
		db.cloud?.upgrades?.[workspaceId] ??
		db.cloud?.addons?.[workspaceId]
	);
}

/**
 * The operator who reviews transfers, played by a clock: a proof is approved a few seconds after
 * it came in. `sessionStorage['oxarium-mock-review']` says otherwise: `hold` leaves it waiting,
 * `reject` turns it down, `now` does not wait.
 */
const REVIEW_MS = 6_000;
export function reviewProofs(db: MockDb): void {
	const said =
		typeof sessionStorage === 'undefined' ? null : sessionStorage.getItem('oxarium-mock-review');
	if (said === 'hold') return;
	const open = [
		...Object.values(db.cloud?.unpaid ?? {}),
		...Object.values(db.cloud?.upgrades ?? {}),
		...Object.values(db.cloud?.addons ?? {})
	];
	for (const { checkout } of open) {
		const manual = checkout.manual;
		if (manual?.status !== 'awaiting_review' || !manual.proof_at) continue;
		if (said !== 'now' && Date.now() - Date.parse(manual.proof_at) < REVIEW_MS) continue;
		if (said === 'reject') manual.status = 'rejected';
		else payCheckout(db, checkout.checkout_url);
	}
}

/** Drops the workspaces nobody paid for in time. */
export function sweepUnpaid(db: MockDb): void {
	for (const [id, entry] of Object.entries(db.cloud?.unpaid ?? {})) {
		if (Date.now() - entry.created_at < UNPAID_HOURS * HOUR) continue;
		delete db.cloud!.unpaid[id];
		db.workspaces = db.workspaces.filter((w) => w.id !== id);
		db.memberships = db.memberships.filter((m) => m.workspace_id !== id);
	}
}

/**
 * The checkout page, paid: the workspace starts its plan. Returns where the page sends the
 * payer back to (the workspace), or null when the address is no open checkout of the mock.
 */
export function payCheckout(db: MockDb, url: string): string | null {
	const found = Object.entries(db.cloud?.unpaid ?? {}).find(
		([, entry]) => entry.checkout.checkout_url === url
	);
	if (!found) {
		// The difference of an upgrade: the plan switches, back on the billing page.
		const upgrade = Object.entries(db.cloud?.upgrades ?? {}).find(
			([, entry]) => entry.checkout.checkout_url === url
		);
		if (!upgrade) return payAddOn(db, url);
		const ws = db.workspaces.find((w) => w.id === upgrade[0]);
		delete db.cloud!.upgrades![upgrade[0]];
		if (!ws) return '/';
		(db.cloud!.paid ??= []).push(ws.id);
		recordPayment(db, ws.id, upgrade[1].checkout, upgrade[1].plan);
		applyUpgrade(db, ws.id, upgrade[1].plan);
		return `/w/${ws.slug}/plan`;
	}
	const [workspaceId, entry] = found;
	const ws = db.workspaces.find((w) => w.id === workspaceId);
	delete db.cloud!.unpaid[workspaceId];
	if (!ws) return '/';
	(db.cloud!.paid ??= []).push(ws.id);
	recordPayment(db, ws.id, entry.checkout, entry.plan);
	startPlan(db, workspaceId, entry.plan);
	return `/w/${ws.slug}`;
}

/** A larger size, paid: the service runs on it from now. */
function payAddOn(db: MockDb, url: string): string | null {
	const found = Object.entries(db.cloud?.addons ?? {}).find(
		([, entry]) => entry.checkout.checkout_url === url
	);
	if (!found) return null;
	const [workspaceId, entry] = found;
	delete db.cloud!.addons![workspaceId];
	const ws = db.workspaces.find((w) => w.id === workspaceId);
	if (!ws) return '/';
	(db.cloud!.paid ??= []).push(ws.id);
	recordPayment(db, ws.id, entry.checkout, entry.plan);
	const runtime = db.compute?.[entry.project_id]?.runtimes.find(
		(r) => r.environment_id === entry.environment_id && r.service_id === entry.service_id
	);
	if (runtime) applySize(runtime, entry.size);
	return `/w/${ws.slug}/plan`;
}

export const isCheckoutUrl = (url: string) => url.startsWith(`${CHECKOUT_ORIGIN}/pay/`);

// ------------------------------------------------------------------ routes

const cloudOnly = (ctx: Ctx) => {
	if (!isCloud(ctx.db)) fail(404, 'not_found');
	return ctx.db.cloud!;
};

// compute.md "Compute sizes": the catalog, and what each is on a workspace's plan. Free is fixed
// on `nano`; Pro includes `micro` and sells the larger ones (placeholder prices).
const MIB = 1024 ** 2;
const SIZES: {
	name: string;
	cpu_millis: number;
	memory_bytes: number;
	label: string;
	/** The add-on price a month per currency, in minor units; null: never an add-on. */
	prices: Record<Currency, number> | null;
}[] = [
	{
		name: 'nano',
		cpu_millis: 500,
		memory_bytes: 512 * MIB,
		label: '0.5 vCPU · 512 MB RAM',
		prices: null
	},
	{
		name: 'micro',
		cpu_millis: 1000,
		memory_bytes: 1024 * MIB,
		label: '1 vCPU · 1 GB RAM',
		prices: { IDR: 25_000, USD: 500 }
	},
	{
		name: 'small',
		cpu_millis: 2000,
		memory_bytes: 2048 * MIB,
		label: '2 vCPU · 2 GB RAM',
		prices: { IDR: 50_000, USD: 1_000 }
	},
	{
		name: 'medium',
		cpu_millis: 2000,
		memory_bytes: 4096 * MIB,
		label: '2 vCPU · 4 GB RAM',
		prices: { IDR: 100_000, USD: 2_000 }
	},
	{
		name: 'large',
		cpu_millis: 4000,
		memory_bytes: 8192 * MIB,
		label: '4 vCPU · 8 GB RAM',
		prices: { IDR: 200_000, USD: 4_000 }
	}
];

function sizesFor(plan: string | null, currency: Currency | null) {
	return SIZES.map(({ prices, ...size }, index) => {
		const availability =
			plan === null
				? null
				: plan === 'free'
					? index === 0
						? ('included' as const)
						: ('not_allowed' as const)
					: index <= 1
						? ('included' as const)
						: ('add_on' as const);
		return {
			...size,
			availability,
			// With a workspace: in its currency. Without one: IDR, the deprecated way.
			monthly_price: availability === 'add_on' && prices ? prices[currency ?? 'IDR'] : null,
			currency: availability === 'add_on' ? (currency ?? 'IDR') : null,
			monthly_prices: prices
		};
	});
}

/** What of a service its size is about. */
type Sized = {
	service_id: string;
	environment_id: string;
	runtime?: string | null;
	resources: { cpu_millis: number; memory_bytes: number };
	size?: string | null;
	size_pending?: string | null;
};

/** The size a service runs on: the one chosen, or the largest its memory covers. */
const sizeOf = (runtime: Sized) =>
	runtime.size ??
	([...SIZES].reverse().find((s) => s.memory_bytes <= runtime.resources.memory_bytes) ?? SIZES[0])
		.name;

function applySize(runtime: Sized, name: string): void {
	const size = SIZES.find((s) => s.name === name)!;
	runtime.size = name;
	runtime.resources = { cpu_millis: size.cpu_millis, memory_bytes: size.memory_bytes };
}

/**
 * A service as the hosted edition shows it (compute.md "Compute sizes"): on a size of the
 * catalogue, and with the larger one that waits for its payment. A static service has none.
 */
export function withSize<T extends Sized>(db: MockDb, workspaceId: string, runtime: T): T {
	if (!isCloud(db) || runtime.runtime === 'static') return runtime;
	const addon = db.cloud!.addons?.[workspaceId];
	const waits =
		addon?.service_id === runtime.service_id && addon.environment_id === runtime.environment_id;
	return { ...runtime, size: sizeOf(runtime), size_pending: waits ? addon.size : null };
}

/**
 * `PATCH … { size }`: a size the plan includes applies at once; an add-on waits for its
 * payment (`size_pending`, and the workspace's plan says what is due); one the plan does not
 * allow is `403 plan_required`.
 */
export function chooseSize(
	db: MockDb,
	workspaceId: string,
	projectId: string,
	runtime: Sized,
	name: unknown
): void {
	const plan = planNameOf(db, workspaceId);
	const currency = currencyOf(db, workspaceId);
	const size = sizesFor(plan, currency).find((s) => s.name === name);
	validate([['size', size !== undefined, 'invalid']]);
	if (!size) return;
	if (size.availability === 'not_allowed') fail(403, 'plan_required');
	// Asking again replaces what this service was waiting for.
	const addons = (db.cloud!.addons ??= {});
	const waiting = addons[workspaceId];
	if (
		waiting?.service_id === runtime.service_id &&
		waiting.environment_id === runtime.environment_id
	)
		delete addons[workspaceId];
	if (size.name === sizeOf(runtime)) return;
	if (size.availability === 'add_on' && size.monthly_price !== null) {
		addons[workspaceId] = {
			size: size.name,
			project_id: projectId,
			environment_id: runtime.environment_id,
			service_id: runtime.service_id,
			plan,
			checkout: newCheckout('add_on', plan, size.monthly_price, currency)
		};
		return;
	}
	applySize(runtime, size.name);
}

export const cloudRoutes: [method: string, pattern: string, handler: Handler][] = [
	[
		'GET',
		'/v1/compute/sizes',
		(ctx) => {
			const workspaceId = ctx.url.searchParams.get('workspace_id');
			return json(200, {
				data: sizesFor(
					workspaceId ? planNameOf(ctx.db, workspaceId) : null,
					workspaceId && isCloud(ctx.db) ? currencyOf(ctx.db, workspaceId) : null
				)
			});
		}
	],
	[
		'GET',
		'/v1/plans',
		({ db }) =>
			json(200, {
				enabled: isCloud(db),
				data: isCloud(db) ? offeredPlans(db) : []
			})
	],
	[
		'POST',
		'/v1/auth/email-link',
		(ctx) => {
			const cloud = cloudOnly(ctx);
			const email = str(ctx.body, 'email').trim().toLowerCase();
			validate([['email', EMAIL.test(email), 'invalid']]);
			const hour = cloud.links.filter(
				(l) => l.email === email && l.expires_at > Date.now() + (LINK_MINUTES - 60) * 60_000
			);
			if (hour.length >= 5) fail(429, 'rate_limited');
			// The mail: a test (or a person trying the mock) reads the newest link from here.
			cloud.links.push({
				token: randomToken(32),
				email,
				return_to: safeReturn(ctx.body.return_to),
				expires_at: Date.now() + LINK_MINUTES * 60_000,
				used: false
			});
			return new Response(null, { status: 202 });
		}
	],
	[
		'POST',
		'/v1/auth/email-link/verify',
		(ctx) => {
			const cloud = cloudOnly(ctx);
			const token = str(ctx.body, 'token');
			const link = cloud.links.find((l) => l.token === token);
			// Unknown, expired and used all answer alike.
			if (!link || link.used || link.expires_at < Date.now()) fail(401, 'invalid_credentials');
			link!.used = true;
			const { account, created } = accountFor(ctx, link!.email, '', 'email_link');
			if (account.mfa_enabled) {
				const ticket = randomToken(32);
				ctx.db.mfa_tickets.push({
					ticket,
					account_id: account.id,
					expires_at: Date.now() + 5 * 60_000
				});
				return json(200, { status: 'mfa_required', mfa_ticket: ticket });
			}
			startSession(ctx, account);
			return json(200, {
				status: 'ok',
				account: accountView(ctx.db, account),
				return_to: link!.return_to,
				created
			});
		}
	],
	[
		'POST',
		'/v1/workspaces/:workspace/plan/checkout',
		(ctx) => {
			const ws = workspaceById(ctx, ctx.params.workspace);
			requireRole(ctx, ws.id, 'owner');
			const entry = ctx.db.cloud?.unpaid[ws.id];
			if (!entry) fail(409, 'conflict');
			// The open checkout again, or a new one when the last expired.
			if (Date.parse(entry!.checkout.expires_at) < Date.now())
				entry!.checkout = checkoutFor(ctx.db, ws.id, entry!.plan);
			return json(200, entry!.checkout);
		}
	],
	[
		// A stand-in until the contract says how a proof is sent (billing.md: JPEG, PNG or PDF,
		// at most 5 MiB, straight to storage): what the file is, and the payment waits for review.
		'POST',
		'/v1/workspaces/:workspace/plan/checkout/proof',
		(ctx) => {
			const ws = workspaceById(ctx, ctx.params.workspace);
			requireRole(ctx, ws.id, 'owner');
			const manual = openCheckout(ctx.db, ws.id)?.checkout.manual;
			if (!manual) fail(409, 'conflict');
			const name = str(ctx.body, 'name');
			const size = Number(ctx.body.size);
			validate([
				['file', name.length > 0, 'required'],
				[
					'file',
					['image/jpeg', 'image/png', 'application/pdf'].includes(str(ctx.body, 'content_type')),
					'invalid'
				],
				['file', Number.isFinite(size) && size > 0 && size <= 5 * MIB, 'too_large']
			]);
			Object.assign(manual!, {
				status: 'awaiting_review',
				proof_name: name,
				proof_at: new Date().toISOString()
			});
			audit(ctx, ws.id, 'workspace.payment_proof', { type: 'workspace', id: ws.id, name: ws.name });
			return json(200, openCheckout(ctx.db, ws.id)!.checkout);
		}
	]
];
