// Mock of the three pillars the contract does not define yet: end-user auth, billing and
// analytics (development only; compute follows the contract draft in ./compute). The shapes are the dashboard's proposal, see
// `#lib/features/{enduser,billing,analytics}/api.ts`. The demo workspace gets projects in
// different states (busy, failing, quiet, empty); a project created by hand starts empty.
import type { Analytics, AnalyticsRange, AnalyticsTotals } from '#lib/features/analytics/api.js';
import type {
	BillingSummary,
	Connection,
	Payment,
	PaymentMethod,
	PaymentStatus,
	Product,
	Provider,
	WebhookDelivery
} from '#lib/features/billing/api.js';
import type { Attribute, AuthSettings, EndUser, SignInMethod } from '#lib/features/enduser/api.js';
import {
	empty,
	fail,
	json,
	now,
	paginate,
	projectById,
	requireRole,
	str,
	validate,
	type Ctx,
	type Handler
} from './context';
import { slugify, uuid, type MockDb, type MockProject } from './db';

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
const iso = (msAgo: number) => new Date(Date.now() - msAgo).toISOString();

export type MockPillars = {
	auth: Pick<AuthSettings, 'methods' | 'branding'> & { redirect_uris: string[] };
	users: EndUser[];
	attributes: Attribute[];
	/** The project's own payment connection; null follows the workspace. */
	connection: Connection | null;
	products: Product[];
	payments: Payment[];
	deliveries: WebhookDelivery[];
	/** Start of payment references, which is how the platform tells projects apart (BL-06). */
	reference_prefix: string;
	/** Visitors on an ordinary day; 0 = the script was never installed. */
	traffic: number;
	seed: number;
};

export const PILLAR_FEATURES = ['auth', 'billing', 'analytics'] as const;

/** Deterministic pseudo-random numbers, so a project's sample data is stable across reloads. */
function random(seed: number) {
	let state = seed >>> 0 || 1;
	return () => {
		state = (state + 0x6d2b79f5) >>> 0;
		let t = state;
		t = Math.imul(t ^ (t >>> 15), t | 1);
		t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}

function emptyPillars(project: MockProject, seed = 1): MockPillars {
	return {
		auth: {
			methods: { google: false, email_code: true, password: true },
			branding: { app_name: project.name, accent: '#0b7a75', logo_url: null },
			redirect_uris: []
		},
		users: [],
		attributes: [],
		connection: null,
		products: [],
		payments: [],
		deliveries: [],
		reference_prefix: 'ORD',
		traffic: 0,
		seed
	};
}

export function pillarsOf(db: MockDb, project: MockProject): MockPillars {
	db.pillars ??= {};
	return (db.pillars[project.id] ??= emptyPillars(project));
}

export function dropPillars(db: MockDb, projectId: string): void {
	if (db.pillars) delete db.pillars[projectId];
}

// ------------------------------------------------------------------ demo data

const FIRST = ['Ayu', 'Bagus', 'Citra', 'Dewi', 'Eko', 'Fitri', 'Gilang', 'Hana', 'Indra', 'Joko'];
const LAST = ['Saputra', 'Wulandari', 'Hidayat', 'Permata', 'Nugroho', 'Maharani', 'Kurniawan'];
function people(rand: () => number, count: number): EndUser[] {
	const users: EndUser[] = [];
	for (let i = 0; i < count; i += 1) {
		const first = FIRST[Math.floor(rand() * FIRST.length)] ?? 'Ayu';
		const last = LAST[Math.floor(rand() * LAST.length)] ?? 'Saputra';
		const joined = rand() ** 2 * 80 * DAY + HOUR;
		const methods: SignInMethod[] =
			rand() < 0.55 ? ['google'] : rand() < 0.6 ? ['email_code'] : ['password'];
		users.push({
			id: uuid(Date.now() - joined),
			email: `${first}.${last}${i}@example.com`.toLowerCase(),
			name: rand() < 0.85 ? `${first} ${last}` : null,
			status: rand() < 0.03 ? 'banned' : 'active',
			methods,
			projects: 1 + Math.floor(rand() * 3),
			joined_at: iso(joined),
			last_seen_at: rand() < 0.9 ? iso(joined * rand() * 0.5) : null
		});
	}
	return users.sort((a, b) => b.joined_at.localeCompare(a.joined_at));
}

const PRICES = [49_000, 99_000, 149_000, 25_000, 50_000, 100_000];

function sales(
	state: MockPillars,
	rand: () => number,
	provider: Provider,
	count: number,
	reviews: number
): void {
	const prefix = state.reference_prefix;
	for (let i = 0; i < count; i += 1) {
		const ago = rand() ** 1.6 * 30 * DAY + 5 * MIN;
		const roll = rand();
		let status: PaymentStatus =
			roll < 0.78 ? 'paid' : roll < 0.86 ? 'pending' : roll < 0.93 ? 'expired' : 'failed';
		let method: PaymentMethod =
			provider === 'manual'
				? 'manual_transfer'
				: (['qris', 'qris', 'virtual_account', 'ewallet'] as const)[Math.floor(rand() * 4)];
		if (i < reviews) {
			status = 'awaiting_review';
			method = 'manual_transfer';
		}
		if (ago > 2 * DAY && status === 'pending') status = 'expired';
		const product = state.products[Math.floor(rand() * state.products.length)];
		const user = state.users[Math.floor(rand() * state.users.length)];
		const reference = `${prefix}-${(100_000 + Math.floor(rand() * 899_999)).toString()}`;
		const payment: Payment = {
			id: uuid(Date.now() - ago),
			reference,
			status,
			amount: product?.amount ?? PRICES[Math.floor(rand() * PRICES.length)],
			currency: 'IDR',
			method,
			provider: method === 'manual_transfer' ? 'manual' : provider,
			product_name: product?.name ?? 'Order',
			customer_email: user?.email ?? 'guest@example.com',
			has_proof: method === 'manual_transfer' && status !== 'pending',
			created_at: iso(ago),
			paid_at: status === 'paid' ? iso(ago - 4 * MIN) : null
		};
		state.payments.push(payment);
		if (status === 'paid' || status === 'failed' || status === 'expired') {
			const failing = rand() < 0.06;
			state.deliveries.push({
				id: uuid(Date.now() - ago),
				event: `payment.${status}` as WebhookDelivery['event'],
				payment_reference: reference,
				status: failing ? (ago < 6 * HOUR ? 'retrying' : 'failed') : 'delivered',
				attempts: failing ? 3 + Math.floor(rand() * 3) : 1,
				response_status: failing ? 502 : 200,
				created_at: iso(ago - 4 * MIN),
				next_attempt_at: failing && ago < 6 * HOUR ? iso(-10 * MIN) : null
			});
		}
	}
	state.payments.sort((a, b) => b.created_at.localeCompare(a.created_at));
	state.deliveries.sort((a, b) => b.created_at.localeCompare(a.created_at));
}

function product(
	name: string,
	kind: Product['kind'],
	amount: number,
	extra: Partial<Product> = {}
): Product {
	return {
		id: uuid(Date.now() - 40 * DAY),
		name,
		kind,
		amount,
		currency: 'IDR',
		interval: kind === 'subscription' ? 'month' : null,
		entitlement: null,
		active: true,
		created_at: iso(40 * DAY),
		...extra
	};
}

function attribute(name: string, extra: Partial<Attribute> = {}): Attribute {
	return {
		id: uuid(Date.now() - 30 * DAY),
		name,
		type: 'string',
		scope: 'project',
		writable_by: 'backend',
		include_in_session: false,
		created_at: iso(30 * DAY),
		...extra
	};
}

/** Fills the demo workspace: four projects in four different situations. */
export function seedDemoPillars(db: MockDb): void {
	db.pillars = {};
	const named = (name: string) => db.projects.find((p) => p.name === name);

	// Storefront: everything in use.
	const storefront = named('Storefront');
	if (storefront) {
		const rand = random(11);
		const state = (db.pillars[storefront.id] = emptyPillars(storefront, 11));
		state.reference_prefix = 'SF';
		state.auth.methods = { google: true, email_code: true, password: false };
		state.auth.redirect_uris = ['https://toko.example.com/auth/callback'];
		state.users = people(rand, 64);
		state.attributes = [
			attribute('plan', { type: 'enum', include_in_session: true, scope: 'workspace' }),
			attribute('phone', { writable_by: 'user' }),
			attribute('newsletter', { type: 'boolean', writable_by: 'user' })
		];
		state.products = [
			product('Pro', 'subscription', 99_000, { entitlement: 'pro' }),
			product('Top-up 50.000', 'top_up', 50_000),
			product('Gift card', 'one_time', 149_000),
			product('Starter (old)', 'subscription', 49_000, { active: false, entitlement: 'starter' })
		];
		sales(state, rand, 'midtrans', 120, 0);
		state.traffic = 480;
	}

	// Checkout: manual transfers waiting for someone.
	const checkout = named('Checkout');
	if (checkout) {
		const rand = random(23);
		const state = (db.pillars[checkout.id] = emptyPillars(checkout, 23));
		state.reference_prefix = 'CO';
		state.users = people(rand, 18);
		state.products = [product('Order', 'one_time', 100_000)];
		state.connection = {
			source: 'project',
			provider: 'manual',
			mode: 'live',
			status: 'connected',
			bank: { name: 'BCA', account_number: '8830 1234 567', account_holder: 'PT Acme Niaga' },
			updated_at: iso(12 * DAY)
		};
		sales(state, rand, 'manual', 26, 3);
		state.traffic = 90;
	}

	// Search: a handful of users, nothing else yet (no script, no products).
	const search = named('Search');
	if (search) {
		const rand = random(37);
		const state = (db.pillars[search.id] = emptyPillars(search, 37));
		state.users = people(rand, 5);
	}
	// "Billing API" stays empty: the first-run state of every pillar.
}

/** The demo workspace pays through Midtrans; a workspace made by hand has no connection yet. */
function workspaceConnection(db: MockDb, project: MockProject): Connection | null {
	const ws = db.workspaces.find((w) => w.id === project.workspace_id);
	if (ws?.slug !== 'acme' || !db.pillars || Object.keys(db.pillars).length === 0) return null;
	return {
		source: 'workspace',
		provider: 'midtrans',
		mode: 'live',
		status: 'connected',
		bank: null,
		updated_at: ws.created_at
	};
}

// ------------------------------------------------------------------ views

const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);

function billingSummary(db: MockDb, project: MockProject, state: MockPillars): BillingSummary {
	const daily = Array.from({ length: 30 }, () => 0);
	const startToday = new Date().setHours(0, 0, 0, 0);
	for (const payment of state.payments) {
		if (payment.status !== 'paid' || !payment.paid_at) continue;
		const days = Math.floor((startToday + DAY - Date.parse(payment.paid_at)) / DAY);
		if (days >= 0 && days < 30) daily[29 - days] += payment.amount;
	}
	const recent = (status: PaymentStatus) =>
		state.payments.filter(
			(p) => p.status === status && Date.now() - Date.parse(p.created_at) < 30 * DAY
		).length;
	const last30 = sum(daily);
	return {
		currency: 'IDR',
		connection: state.connection ?? workspaceConnection(db, project),
		// The sample only spans 30 days: give the comparison a plausible earlier period.
		revenue: {
			today: daily[29] ?? 0,
			last_30d: last30,
			previous_30d: Math.round(last30 * (0.8 + (state.seed % 7) * 0.02))
		},
		payments: {
			paid_30d: recent('paid'),
			pending: state.payments.filter((p) => p.status === 'pending').length,
			failed_30d: recent('failed') + recent('expired')
		},
		awaiting_review: state.payments.filter((p) => p.status === 'awaiting_review').length,
		active_subscriptions: Math.round(
			state.payments.filter((p) => p.status === 'paid').length *
				(state.products.some((p) => p.kind === 'subscription' && p.active) ? 0.35 : 0)
		),
		daily
	};
}

function authSettings(db: MockDb, project: MockProject, state: MockPillars): AuthSettings {
	const ws = db.workspaces.find((w) => w.id === project.workspace_id);
	const since = Date.now() - 7 * DAY;
	return {
		project_id: project.id,
		login_url: `https://login.${ws?.slug ?? 'workspace'}.oxarium.app/${project.slug}`,
		methods: state.auth.methods,
		branding: state.auth.branding,
		oidc: {
			issuer: `https://login.${ws?.slug ?? 'workspace'}.oxarium.app`,
			client_id: `oxc_${project.id.replace(/-/g, '').slice(0, 20)}`,
			redirect_uris: state.auth.redirect_uris
		},
		users: {
			total: state.users.length,
			new_7d: state.users.filter((u) => Date.parse(u.joined_at) >= since).length,
			active_7d: state.users.filter((u) => u.last_seen_at && Date.parse(u.last_seen_at) >= since)
				.length,
			banned: state.users.filter((u) => u.status === 'banned').length
		}
	};
}

const PAGES = ['/', '/products', '/products/kopi-arabika', '/cart', '/checkout', '/blog', '/about'];
const SOURCES = ['Direct', 'google.com', 'instagram.com', 'tiktok.com', 'wa.me', 'facebook.com'];
const CAMPAIGNS = ['harbolnas', 'ramadan-sale', 'newsletter-12', 'influencer-ayu'];

function share(total: number, names: string[], rand: () => number) {
	let left = total;
	return names
		.map((name, i) => {
			const part = i === names.length - 1 ? left : Math.round(left * (0.3 + rand() * 0.25));
			left -= part;
			return { name, visitors: Math.max(0, part) };
		})
		.filter((item) => item.visitors > 0)
		.sort((a, b) => b.visitors - a.visitors);
}

function analyticsView(state: MockPillars, range: AnalyticsRange): Analytics {
	const hourly = range === '24h';
	const buckets = hourly ? 24 : range === '7d' ? 7 : 30;
	const step = hourly ? HOUR : DAY;
	const end = hourly ? new Date().setMinutes(0, 0, 0) : new Date().setHours(0, 0, 0, 0);
	// One value per bucket of absolute time, so the same day shows the same number in every range.
	const visitorsAt = (at: number) => {
		if (state.traffic === 0) return 0;
		const date = new Date(at);
		const rand = random(state.seed * 7919 + Math.floor(at / step));
		const weekly = [0.82, 1, 1.04, 1.02, 1.08, 1.22, 0.95][date.getDay()] ?? 1;
		const base = hourly
			? (state.traffic / 24) *
				(0.35 + Math.sin(((date.getHours() - 6) / 24) * Math.PI * 2) * 0.5 + 0.6)
			: state.traffic * weekly;
		return Math.max(0, Math.round(base * (0.8 + rand() * 0.4)));
	};
	const series = Array.from({ length: buckets }, (_, i) => {
		const at = end - (buckets - 1 - i) * step;
		const visitors = visitorsAt(at);
		return { at: new Date(at).toISOString(), visitors, pageviews: Math.round(visitors * 2.6) };
	});
	const before = Array.from({ length: buckets }, (_, i) =>
		visitorsAt(end - (2 * buckets - 1 - i) * step)
	);
	const span = buckets * step;
	const within = (from: number, to: number) => (iso: string | null) =>
		iso !== null && Date.parse(iso) >= from && Date.parse(iso) < to;
	const totals = (visitors: number, from: number, to: number): AnalyticsTotals => {
		const paid = state.payments.filter((p) => p.status === 'paid' && within(from, to)(p.paid_at));
		return {
			visitors,
			pageviews: Math.round(visitors * 2.6),
			new_users: state.users.filter((u) => within(from, to)(u.joined_at)).length,
			active_users: state.users.filter((u) => within(from, to)(u.last_seen_at)).length,
			revenue: sum(paid.map((p) => p.amount)),
			conversion: visitors > 0 ? Math.min(1, paid.length / visitors) : 0
		};
	};
	const edge = end + step;
	const current = totals(sum(series.map((p) => p.visitors)), edge - span, edge);
	const rand = random(state.seed + buckets);
	return {
		range,
		currency: 'IDR',
		receiving: state.traffic > 0,
		script_url: 'https://a.oxarium.app/v1.js',
		series,
		totals: current,
		previous: totals(sum(before), edge - 2 * span, edge - span),
		pages: share(current.visitors, PAGES, rand).map((p) => ({
			path: p.name,
			visitors: p.visitors
		})),
		referrers: share(current.visitors, SOURCES, rand).map((p) => ({
			source: p.name,
			visitors: p.visitors
		})),
		campaigns: share(Math.round(current.visitors * 0.22), CAMPAIGNS, rand)
	};
}

// ------------------------------------------------------------------ routes

function projectState(ctx: Ctx, min: 'viewer' | 'developer' | 'admin' = 'viewer') {
	const project = projectById(ctx, ctx.params.project ?? '');
	requireRole(ctx, project.workspace_id, min);
	return { project, state: pillarsOf(ctx.db, project) };
}

/** Finds the project that owns an item (a user, a payment, …) and checks the caller's role. */
function owning<T extends { id: string }>(
	ctx: Ctx,
	pick: (state: MockPillars) => T[],
	id: string,
	min: 'developer' | 'admin'
): { item: T; state: MockPillars; project: MockProject } {
	for (const [projectId, state] of Object.entries(ctx.db.pillars ?? {})) {
		const item = pick(state).find((candidate) => candidate.id === id);
		const project = ctx.db.projects.find((p) => p.id === projectId);
		if (item && project) {
			requireRole(ctx, project.workspace_id, min);
			return { item, state, project };
		}
	}
	return fail(404, 'not_found');
}

const ATTRIBUTE_NAME = /^[a-z][a-z0-9_]{0,39}$/;

export const pillarRoutes: [method: string, pattern: string, handler: Handler][] = [
	// ---------------------------------------------------------------- auth (end users)
	[
		'GET',
		'/v1/projects/:project/auth',
		(ctx) => {
			const { project, state } = projectState(ctx);
			return json(200, authSettings(ctx.db, project, state));
		}
	],
	[
		'PATCH',
		'/v1/projects/:project/auth',
		(ctx) => {
			const { project, state } = projectState(ctx, 'admin');
			const methods = ctx.body.methods as Partial<Record<SignInMethod, unknown>> | undefined;
			if (methods && typeof methods === 'object') {
				const next = { ...state.auth.methods };
				for (const key of ['google', 'email_code', 'password'] as const) {
					if (typeof methods[key] === 'boolean') next[key] = methods[key];
				}
				// People must keep at least one way in.
				if (!Object.values(next).some(Boolean)) fail(409, 'conflict');
				state.auth.methods = next;
			}
			const branding = ctx.body.branding as Record<string, unknown> | undefined;
			if (branding && typeof branding === 'object') {
				const name = typeof branding.app_name === 'string' ? branding.app_name.trim() : undefined;
				const accent = typeof branding.accent === 'string' ? branding.accent : undefined;
				validate([
					['app_name', name === undefined || (name.length > 0 && name.length <= 64), 'required'],
					['accent', accent === undefined || /^#[0-9a-f]{6}$/i.test(accent), 'invalid_format']
				]);
				if (name !== undefined) state.auth.branding.app_name = name;
				if (accent !== undefined) state.auth.branding.accent = accent.toLowerCase();
			}
			if (Array.isArray(ctx.body.redirect_uris)) {
				const uris = ctx.body.redirect_uris.filter((u): u is string => typeof u === 'string');
				validate([
					['redirect_uris', uris.every((u) => /^https?:\/\/\S+$/.test(u)), 'invalid_format']
				]);
				state.auth.redirect_uris = uris;
			}
			return json(200, authSettings(ctx.db, project, state));
		}
	],
	[
		'GET',
		'/v1/projects/:project/users',
		(ctx) => {
			const { state } = projectState(ctx);
			const search = (ctx.url.searchParams.get('search') ?? '').trim().toLowerCase();
			const status = ctx.url.searchParams.get('status');
			const list = state.users.filter(
				(u) =>
					(!status || u.status === status) &&
					(!search || u.email.includes(search) || (u.name ?? '').toLowerCase().includes(search))
			);
			return json(200, paginate(ctx, list));
		}
	],
	[
		'POST',
		'/v1/users/:user/ban',
		(ctx) => {
			const { item } = owning(ctx, (s) => s.users, ctx.params.user ?? '', 'admin');
			item.status = 'banned';
			return json(200, item);
		}
	],
	[
		'POST',
		'/v1/users/:user/unban',
		(ctx) => {
			const { item } = owning(ctx, (s) => s.users, ctx.params.user ?? '', 'admin');
			item.status = 'active';
			return json(200, item);
		}
	],
	[
		'DELETE',
		'/v1/users/:user',
		(ctx) => {
			const { item, state } = owning(ctx, (s) => s.users, ctx.params.user ?? '', 'admin');
			if (str(ctx.body, 'confirm_email') !== item.email) fail(422, 'confirmation_mismatch');
			state.users = state.users.filter((u) => u.id !== item.id);
			return empty();
		}
	],
	[
		'GET',
		'/v1/projects/:project/attributes',
		(ctx) => json(200, { data: projectState(ctx).state.attributes })
	],
	[
		'POST',
		'/v1/projects/:project/attributes',
		(ctx) => {
			const { state } = projectState(ctx, 'admin');
			const name = str(ctx.body, 'name').trim();
			const type = str(ctx.body, 'type') as Attribute['type'];
			validate([
				['name', name.length > 0, 'required'],
				['name', !name || ATTRIBUTE_NAME.test(name), 'invalid_format'],
				['type', ['string', 'number', 'boolean', 'enum', 'date', 'json'].includes(type), 'required']
			]);
			if (state.attributes.some((a) => a.name === name))
				fail(409, 'name_taken', [{ field: 'name', code: 'taken' }]);
			const created: Attribute = {
				id: uuid(),
				name,
				type,
				scope: ctx.body.scope === 'workspace' ? 'workspace' : 'project',
				writable_by: ctx.body.writable_by === 'user' ? 'user' : 'backend',
				include_in_session: ctx.body.include_in_session === true,
				created_at: now()
			};
			state.attributes.push(created);
			return json(201, created);
		}
	],
	[
		'DELETE',
		'/v1/attributes/:attribute',
		(ctx) => {
			const { item, state } = owning(ctx, (s) => s.attributes, ctx.params.attribute ?? '', 'admin');
			state.attributes = state.attributes.filter((a) => a.id !== item.id);
			return empty();
		}
	],

	// ---------------------------------------------------------------- billing
	[
		'GET',
		'/v1/projects/:project/billing',
		(ctx) => {
			const { project, state } = projectState(ctx);
			return json(200, billingSummary(ctx.db, project, state));
		}
	],
	[
		'POST',
		'/v1/projects/:project/billing/connection',
		(ctx) => {
			const { project, state } = projectState(ctx, 'admin');
			const provider = str(ctx.body, 'provider') as Provider;
			const manual = provider === 'manual';
			const bank = (ctx.body.bank ?? {}) as Record<string, unknown>;
			const text = (value: unknown) => (typeof value === 'string' ? value.trim() : '');
			validate([
				['provider', ['manual', 'midtrans', 'xendit', 'stripe'].includes(provider), 'required'],
				['secret_key', manual || str(ctx.body, 'secret_key').trim().length >= 8, 'required'],
				['bank_name', !manual || text(bank.name).length > 0, 'required'],
				['account_number', !manual || text(bank.account_number).length > 0, 'required'],
				['account_holder', !manual || text(bank.account_holder).length > 0, 'required']
			]);
			state.connection = {
				source: 'project',
				provider,
				mode: ctx.body.mode === 'test' ? 'test' : 'live',
				status: 'connected',
				bank: manual
					? {
							name: text(bank.name),
							account_number: text(bank.account_number),
							account_holder: text(bank.account_holder)
						}
					: null,
				updated_at: now()
			};
			return json(200, billingSummary(ctx.db, project, state));
		}
	],
	[
		'DELETE',
		'/v1/projects/:project/billing/connection',
		(ctx) => {
			const { project, state } = projectState(ctx, 'admin');
			state.connection = null;
			return json(200, billingSummary(ctx.db, project, state));
		}
	],
	[
		'GET',
		'/v1/projects/:project/payments',
		(ctx) => {
			const { state } = projectState(ctx);
			const status = ctx.url.searchParams.get('status');
			return json(
				200,
				paginate(
					ctx,
					state.payments.filter((p) => !status || p.status === status)
				)
			);
		}
	],
	[
		'POST',
		'/v1/payments/:payment/review',
		(ctx) => {
			const { item, state } = owning(ctx, (s) => s.payments, ctx.params.payment ?? '', 'admin');
			if (item.status !== 'awaiting_review') fail(409, 'conflict');
			const approved = str(ctx.body, 'decision') === 'approve';
			item.status = approved ? 'paid' : 'failed';
			item.paid_at = approved ? now() : null;
			state.deliveries.unshift({
				id: uuid(),
				event: approved ? 'payment.paid' : 'payment.failed',
				payment_reference: item.reference,
				status: 'delivered',
				attempts: 1,
				response_status: 200,
				created_at: now(),
				next_attempt_at: null
			});
			return json(200, item);
		}
	],
	[
		'GET',
		'/v1/projects/:project/products',
		(ctx) => json(200, { data: projectState(ctx).state.products })
	],
	[
		'POST',
		'/v1/projects/:project/products',
		(ctx) => {
			const { state } = projectState(ctx, 'admin');
			const name = str(ctx.body, 'name').trim();
			const kind = str(ctx.body, 'kind') as Product['kind'];
			const amount = Number(ctx.body.amount);
			validate([
				['name', name.length > 0, 'required'],
				['name', name.length <= 64, 'too_long'],
				['kind', ['one_time', 'subscription', 'top_up'].includes(kind), 'required'],
				['amount', Number.isInteger(amount) && amount >= 1000, 'invalid_format']
			]);
			if (state.products.some((p) => p.name.toLowerCase() === name.toLowerCase()))
				fail(409, 'name_taken', [{ field: 'name', code: 'taken' }]);
			const entitlement = str(ctx.body, 'entitlement').trim();
			const created = product(name, kind, amount, {
				id: uuid(),
				created_at: now(),
				interval:
					kind === 'subscription' ? (ctx.body.interval === 'year' ? 'year' : 'month') : null,
				entitlement: entitlement ? slugify(entitlement) : null
			});
			state.products.unshift(created);
			return json(201, created);
		}
	],
	[
		'PATCH',
		'/v1/products/:product',
		(ctx) => {
			const { item } = owning(ctx, (s) => s.products, ctx.params.product ?? '', 'admin');
			if (typeof ctx.body.active === 'boolean') item.active = ctx.body.active;
			return json(200, item);
		}
	],
	[
		'GET',
		'/v1/projects/:project/webhook-deliveries',
		(ctx) => json(200, { data: projectState(ctx).state.deliveries.slice(0, 100) })
	],
	[
		'POST',
		'/v1/webhook-deliveries/:delivery/resend',
		(ctx) => {
			const { item } = owning(ctx, (s) => s.deliveries, ctx.params.delivery ?? '', 'developer');
			item.status = 'delivered';
			item.attempts += 1;
			item.response_status = 200;
			item.next_attempt_at = null;
			return json(200, item);
		}
	],

	// ---------------------------------------------------------------- analytics
	[
		'GET',
		'/v1/projects/:project/analytics',
		(ctx) => {
			const { state } = projectState(ctx);
			const range = ctx.url.searchParams.get('range');
			if (range !== '24h' && range !== '7d' && range !== '30d')
				return fail(422, 'validation_failed', [{ field: 'range', code: 'invalid_format' }]);
			return json(200, analyticsView(state, range));
		}
	]
];
