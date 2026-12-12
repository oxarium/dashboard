// Mock of end-user auth, billing and analytics (development only). Auth follows the contract's
// iteration-5 draft (`auth.md`); billing and analytics are still the dashboard's proposal, see
// `#lib/features/{billing,analytics}/api.ts`. Compute follows its own draft in ./compute. The demo workspace gets projects in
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
	Subscription,
	WebhookDelivery
} from '#lib/features/billing/api.js';
import type {
	Attribute,
	AttributeRules,
	AttributeValue,
	AuthBranding,
	EndUser,
	EndUserDetail,
	ProjectAuth,
	SignInMethod,
	WorkspaceAuth
} from '#lib/features/enduser/api.js';
import { safePattern, valueProblem, valueText } from '#lib/features/enduser/values.js';
import {
	empty,
	environmentById,
	fail,
	json,
	now,
	paginate,
	projectById,
	requireRole,
	str,
	validate,
	workspaceById,
	type Ctx,
	type Handler
} from './context';
import { randomToken, slugify, uuid, type MockDb, type MockProject } from './db';

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
const iso = (msAgo: number) => new Date(Date.now() - msAgo).toISOString();

export type MockPillars = {
	/** What the project adds to the workspace's sign-in. */
	auth: {
		disabled_methods: SignInMethod[];
		branding: AuthBranding;
		redirect_uris: string[];
		post_logout_redirect_uris: string[];
	};
	users: EndUser[];
	/** Project-scope definitions; the workspace's are in `MockWorkspaceAuth`. */
	attributes: Attribute[];
	/** People signed out everywhere since they were last seen. */
	signed_out?: string[];
	/** Attribute values by user id, then attribute name. Missing = the attribute's default. */
	values?: Record<string, Record<string, AttributeValue>>;
	/** The project's own payment connection; null follows the workspace. */
	connection: Connection | null;
	products: Product[];
	payments: Payment[];
	subscriptions?: Subscription[];
	deliveries: WebhookDelivery[];
	/** Start of payment references, which is how the platform tells projects apart (BL-06). */
	reference_prefix: string;
	/** Visitors on an ordinary day; 0 = the script was never installed. */
	traffic: number;
	seed: number;
};

/** End-user sign-in of one workspace (`GET/PUT /v1/workspaces/{id}/auth`). */
export type MockWorkspaceAuth = {
	enabled: boolean;
	signup: WorkspaceAuth['signup'];
	methods: WorkspaceAuth['methods'];
	google: { client_id: string | null; has_client_secret: boolean };
	/** null = the instance's sender. */
	sender: Omit<WorkspaceAuth['sender'], 'source'> | null;
	custom_domain: WorkspaceAuth['custom_domain'];
	attributes: Attribute[];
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
			disabled_methods: [],
			branding: {
				app_name: project.name,
				accent: '#0b7a75',
				logo_url: null,
				terms_url: null,
				privacy_url: null
			},
			redirect_uris: [],
			post_logout_redirect_uris: []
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

/** A workspace starts with sign-in off; turning it on is an admin's decision. */
export function workspaceAuthOf(db: MockDb, workspaceId: string): MockWorkspaceAuth {
	db.workspace_auth ??= {};
	return (db.workspace_auth[workspaceId] ??= {
		enabled: false,
		signup: 'open',
		methods: { google: false, email_code: true, password: false },
		google: { client_id: null, has_client_secret: false },
		sender: null,
		custom_domain: null,
		attributes: []
	});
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
			email_verified: true,
			name: rand() < 0.85 ? `${first} ${last}` : null,
			picture_url: null,
			status: 'active',
			banned_reason: null,
			methods,
			projects: 1 + Math.floor(rand() * 3),
			joined_at: iso(joined),
			created_at: iso(joined),
			last_seen_at: rand() < 0.9 ? iso(joined * rand() * 0.5) : null
		});
		const user = users[users.length - 1];
		if (user && rand() < 0.03) {
			user.status = 'banned';
			user.banned_reason = 'Chargeback fraud';
		}
	}
	return users.sort((a, b) => b.created_at.localeCompare(a.created_at));
}

const PRICES = [49_000, 99_000, 149_000, 25_000, 50_000, 100_000];

/** People on a subscription product: most paid up, a few about to lapse, some gone (BL-08). */
function subscribers(state: MockPillars, rand: () => number, count: number): void {
	const plans = state.products.filter((p) => p.kind === 'subscription');
	const list: Subscription[] = [];
	for (const user of state.users.slice(0, count)) {
		const plan = plans[Math.floor(rand() * plans.length)];
		if (!plan?.interval) continue;
		const period = (plan.interval === 'year' ? 365 : 30) * DAY;
		const renewals = Math.floor(rand() ** 2 * 6);
		const roll = rand();
		// How far into the current period they are; negative = it ended that long ago.
		const left =
			roll < 0.62
				? (0.25 + rand() * 0.7) * period
				: roll < 0.8
					? (0.5 + rand() * 5) * DAY
					: -(1 + rand() * 20) * DAY;
		const status: Subscription['status'] =
			left < 0 ? (rand() < 0.3 ? 'canceled' : 'expired') : left < 7 * DAY ? 'ending' : 'active';
		list.push({
			id: uuid(Date.now() - (renewals + 1) * period + left),
			status,
			customer_email: user.email,
			user_id: user.id,
			product_name: plan.name,
			amount: plan.amount,
			currency: plan.currency,
			interval: plan.interval,
			started_at: iso((renewals + 1) * period - left),
			current_period_end: iso(-left),
			reminder_sent_at: left < 7 * DAY ? iso(7 * DAY - left) : null,
			renewals
		});
	}
	// Soonest to end first: that is who needs attention.
	state.subscriptions = list.sort((a, b) =>
		a.current_period_end.localeCompare(b.current_period_end)
	);
}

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
		project_id: null,
		writable_by: 'backend',
		include_in_session: false,
		default: null,
		validation: {},
		created_at: iso(30 * DAY),
		...extra
	};
}

/** Fills the demo workspace: four projects in four different situations. */
export function seedDemoPillars(db: MockDb): void {
	db.pillars = {};
	db.workspace_auth = {};
	const named = (name: string) => db.projects.find((p) => p.name === name);

	// Storefront: everything in use.
	const storefront = named('Storefront');
	if (storefront) {
		const rand = random(11);
		const state = (db.pillars[storefront.id] = emptyPillars(storefront, 11));
		state.reference_prefix = 'SF';
		// The workspace signs people in with Google or an email code; `plan` is known to all of
		// its projects, the rest is Storefront's own.
		const auth = workspaceAuthOf(db, storefront.workspace_id);
		auth.enabled = true;
		auth.methods = { google: true, email_code: true, password: false };
		auth.google = {
			client_id: '482719305566-k2h8v0q1r7.apps.googleusercontent.com',
			has_client_secret: true
		};
		auth.attributes = [
			attribute('plan', {
				type: 'enum',
				include_in_session: true,
				scope: 'workspace',
				default: 'free',
				validation: { options: ['free', 'pro', 'team'] }
			})
		];
		state.auth.redirect_uris = ['https://toko.example.com/auth/callback'];
		state.auth.post_logout_redirect_uris = ['https://toko.example.com/'];
		state.auth.branding.terms_url = 'https://toko.example.com/terms';
		state.users = people(rand, 64);
		const own = (name: string, extra: Partial<Attribute> = {}) =>
			attribute(name, { project_id: storefront.id, ...extra });
		state.attributes = [
			own('phone', {
				writable_by: 'user',
				validation: { max_length: 16, pattern: '\\+?[0-9]{8,15}' }
			}),
			own('newsletter', { type: 'boolean', writable_by: 'user', default: false }),
			own('seats', { type: 'number', default: 1, validation: { min: 1, max: 50 } }),
			own('trial_ends', { type: 'date' })
		];
		// A few people on paid plans, most on the default.
		state.values = {};
		for (const user of state.users) {
			const roll = rand();
			const values: Record<string, AttributeValue> = {};
			if (roll < 0.22) values.plan = 'pro';
			else if (roll < 0.3) values.plan = 'team';
			if (values.plan === 'team') values.seats = 3 + Math.floor(rand() * 12);
			if (rand() < 0.4) values.newsletter = true;
			if (rand() < 0.5) values.phone = `+62812${String(Math.floor(rand() * 1e8)).padStart(8, '0')}`;
			if (Object.keys(values).length > 0) state.values[user.id] = values;
		}
		state.products = [
			product('Pro', 'subscription', 99_000, { entitlement: 'pro' }),
			product('Top-up 50.000', 'top_up', 50_000),
			product('Gift card', 'one_time', 149_000),
			product('Starter (old)', 'subscription', 49_000, { active: false, entitlement: 'starter' })
		];
		sales(state, rand, 'midtrans', 120, 0);
		subscribers(state, rand, 23);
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
		active_subscriptions: (state.subscriptions ?? []).filter(
			(sub) => sub.status === 'active' || sub.status === 'ending'
		).length,
		daily
	};
}

const AUTH_DOMAIN = 'auth.oxarium.app';

function userCounts(users: EndUser[]): ProjectAuth['users'] {
	const since = Date.now() - 7 * DAY;
	return {
		total: users.length,
		new_7d: users.filter((u) => Date.parse(u.created_at) >= since).length,
		active_7d: users.filter((u) => u.last_seen_at && Date.parse(u.last_seen_at) >= since).length,
		banned: users.filter((u) => u.status === 'banned').length
	};
}

function workspaceProjects(db: MockDb, workspaceId: string): MockProject[] {
	return db.projects.filter((p) => p.workspace_id === workspaceId);
}

function workspaceAuthView(db: MockDb, workspaceId: string): WorkspaceAuth {
	const ws = db.workspaces.find((w) => w.id === workspaceId);
	const auth = workspaceAuthOf(db, workspaceId);
	const issuer = auth.enabled ? `https://${ws?.slug ?? 'workspace'}.${AUTH_DOMAIN}` : null;
	return {
		workspace_id: workspaceId,
		enabled: auth.enabled,
		slug: ws?.slug ?? 'workspace',
		issuer,
		login_url: issuer,
		custom_domain: auth.custom_domain,
		signup: auth.signup,
		methods: auth.methods,
		google: { ...auth.google, redirect_uri: issuer ? `${issuer}/callback/google` : null },
		sender: auth.sender
			? { source: 'workspace', ...auth.sender }
			: {
					source: 'instance',
					from: null,
					smtp_host: null,
					smtp_port: null,
					smtp_username: null,
					has_smtp_password: false
				},
		users: userCounts(
			workspaceProjects(db, workspaceId).flatMap((p) => db.pillars?.[p.id]?.users ?? [])
		)
	};
}

function projectAuthView(db: MockDb, project: MockProject, state: MockPillars): ProjectAuth {
	const ws = workspaceAuthView(db, project.workspace_id);
	const off = new Set(state.auth.disabled_methods);
	const clientId = `oxc_${project.id.replace(/-/g, '').slice(0, 20)}`;
	return {
		project_id: project.id,
		enabled: ws.enabled,
		login_url: ws.issuer ? `${ws.issuer}/authorize?client_id=${clientId}` : null,
		methods: {
			google: ws.methods.google && !off.has('google'),
			email_code: ws.methods.email_code && !off.has('email_code'),
			password: ws.methods.password && !off.has('password')
		},
		disabled_methods: state.auth.disabled_methods,
		branding: state.auth.branding,
		oidc: {
			issuer: ws.issuer,
			client_id: clientId,
			redirect_uris: state.auth.redirect_uris,
			automatic_redirect_uris: [`https://${project.slug}.oxarium.app/auth/callback`],
			post_logout_redirect_uris: state.auth.post_logout_redirect_uris
		},
		users: userCounts(state.users)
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
const METHODS = ['google', 'email_code', 'password'] as const;
const isUrl = (value: unknown, schemes = /^https?:$/): value is string => {
	try {
		return typeof value === 'string' && schemes.test(new URL(value).protocol);
	} catch {
		return false;
	}
};

/** The definitions a project sees: the workspace's, then its own. */
function attributesOf(db: MockDb, project: MockProject, state: MockPillars): Attribute[] {
	return [...workspaceAuthOf(db, project.workspace_id).attributes, ...state.attributes];
}

/** A person's attributes: stored values over the defaults. */
function valuesOf(
	db: MockDb,
	project: MockProject,
	state: MockPillars,
	user: EndUser
): Record<string, AttributeValue> {
	const stored = state.values?.[user.id] ?? {};
	return Object.fromEntries(
		attributesOf(db, project, state).map((a) => [a.name, stored[a.name] ?? a.default])
	);
}

function userDetail(
	db: MockDb,
	project: MockProject,
	state: MockPillars,
	user: EndUser
): EndUserDetail {
	// One identity for the workspace (AU-04): this project, then as many others as `projects` says.
	const others = db.projects
		.filter((p) => p.workspace_id === project.workspace_id && p.id !== project.id)
		.slice(0, Math.max(0, user.projects - 1));
	const joined = Date.parse(user.joined_at ?? user.created_at);
	const recent = user.last_seen_at && Date.now() - Date.parse(user.last_seen_at) < 14 * DAY;
	return {
		...user,
		projects: 1 + others.length,
		used_projects: [
			{
				id: project.id,
				name: project.name,
				joined_at: user.joined_at ?? user.created_at,
				last_seen_at: user.last_seen_at
			},
			...others.map((p, i) => ({
				id: p.id,
				name: p.name,
				// Later than this project, never in the future.
				joined_at: new Date(joined + (Date.now() - joined) * (0.2 + 0.3 * i)).toISOString(),
				last_seen_at: i === 0 && user.last_seen_at ? iso(26 * HOUR) : null
			}))
		],
		attributes: valuesOf(db, project, state, user),
		sessions:
			user.status === 'banned' || !recent || state.signed_out?.includes(user.id)
				? 0
				: 1 + (user.email.length % 2)
	};
}

/**
 * A person is addressed under their workspace. The mock keeps people per project, so it looks
 * in the project asked about first, then in the workspace's others.
 */
function workspaceUser(ctx: Ctx, min: 'developer' | 'admin') {
	const ws = workspaceById(ctx, ctx.params.workspace ?? '');
	requireRole(ctx, ws.id, min);
	const asked = ctx.url.searchParams.get('project_id');
	const projects = workspaceProjects(ctx.db, ws.id).sort(
		(a, b) => Number(b.id === asked) - Number(a.id === asked)
	);
	for (const project of projects) {
		const state = pillarsOf(ctx.db, project);
		const user = state.users.find((u) => u.id === ctx.params.user);
		if (user) return { ws, project, state, user };
	}
	return fail(404, 'not_found');
}

/** Sign-in must be on for the workspace before a project can list or change people. */
function authOn(ctx: Ctx, workspaceId: string): void {
	if (!workspaceAuthOf(ctx.db, workspaceId).enabled) fail(409, 'auth_disabled');
}

/** The rules a type may carry, or `undefined` when what was sent is not one of them. */
function attributeRules(type: Attribute['type'], sent: unknown): AttributeRules | undefined {
	const rules = (sent && typeof sent === 'object' ? sent : {}) as Record<string, unknown>;
	const number = (key: string) => (typeof rules[key] === 'number' ? rules[key] : undefined);
	if (type === 'enum') {
		const options = Array.isArray(rules.options)
			? rules.options.filter((o): o is string => typeof o === 'string' && o.length > 0)
			: [];
		return options.length > 0 && options.length <= 50 ? { options } : undefined;
	}
	if (type === 'number') {
		const min = number('min');
		const max = number('max');
		if (min !== undefined && max !== undefined && min > max) return undefined;
		return { ...(min !== undefined ? { min } : {}), ...(max !== undefined ? { max } : {}) };
	}
	if (type === 'string') {
		const length = number('max_length');
		const pattern = typeof rules.pattern === 'string' ? rules.pattern : undefined;
		if (length !== undefined && (!Number.isInteger(length) || length < 1)) return undefined;
		if (pattern && !safePattern(pattern)) return undefined;
		return {
			...(length !== undefined ? { max_length: length } : {}),
			...(pattern ? { pattern } : {})
		};
	}
	return {};
}

/** Validates a new definition from the request body; the path decides its scope. */
function newAttribute(
	ctx: Ctx,
	taken: Attribute[],
	owner: Pick<Attribute, 'scope' | 'project_id'>
): Attribute {
	const name = str(ctx.body, 'name').trim();
	const type = str(ctx.body, 'type') as Attribute['type'];
	const validation = attributeRules(type, ctx.body.validation);
	const initial = (ctx.body.default ?? null) as AttributeValue;
	validate([
		['name', name.length > 0, 'required'],
		['name', !name || ATTRIBUTE_NAME.test(name), 'invalid_format'],
		['type', ['string', 'number', 'boolean', 'enum', 'date', 'json'].includes(type), 'required'],
		['validation', validation !== undefined, 'invalid_format'],
		[
			'default',
			validation === undefined || !valueProblem({ type, validation }, initial),
			'invalid_format'
		]
	]);
	if (taken.some((a) => a.name === name))
		fail(409, 'name_taken', [{ field: 'name', code: 'taken' }]);
	return {
		id: uuid(),
		name,
		type,
		...owner,
		writable_by: ctx.body.writable_by === 'user' ? 'user' : 'backend',
		include_in_session: ctx.body.include_in_session === true,
		default: initial,
		validation: validation ?? {},
		created_at: now()
	};
}

/** A definition by id, wherever it lives, with the project states that hold values of it. */
function attributeById(ctx: Ctx, min: 'developer' | 'admin') {
	const id = ctx.params.attribute ?? '';
	for (const [workspaceId, auth] of Object.entries(ctx.db.workspace_auth ?? {})) {
		const item = auth.attributes.find((a) => a.id === id);
		if (!item) continue;
		requireRole(ctx, workspaceId, 'admin');
		return {
			item,
			remove: () => (auth.attributes = auth.attributes.filter((a) => a.id !== id)),
			states: workspaceProjects(ctx.db, workspaceId).map((p) => pillarsOf(ctx.db, p))
		};
	}
	const { item, state } = owning(ctx, (s) => s.attributes, id, min);
	return {
		item,
		remove: () => (state.attributes = state.attributes.filter((a) => a.id !== id)),
		states: [state]
	};
}

export const pillarRoutes: [method: string, pattern: string, handler: Handler][] = [
	// ---------------------------------------------------------------- auth (end users)
	[
		'GET',
		'/v1/workspaces/:workspace/auth',
		(ctx) => {
			const ws = workspaceById(ctx, ctx.params.workspace ?? '');
			return json(200, workspaceAuthView(ctx.db, ws.id));
		}
	],
	[
		'PUT',
		'/v1/workspaces/:workspace/auth',
		(ctx) => {
			const ws = workspaceById(ctx, ctx.params.workspace ?? '');
			requireRole(ctx, ws.id, 'admin');
			const auth = workspaceAuthOf(ctx.db, ws.id);
			const body = ctx.body;
			const methods = { ...auth.methods };
			if (body.methods && typeof body.methods === 'object') {
				for (const key of METHODS) {
					const value = (body.methods as Record<string, unknown>)[key];
					if (typeof value === 'boolean') methods[key] = value;
				}
			}
			const google = { ...auth.google };
			if (body.google && typeof body.google === 'object') {
				const sent = body.google as Record<string, unknown>;
				if (typeof sent.client_id === 'string') google.client_id = sent.client_id.trim() || null;
				if (typeof sent.client_secret === 'string' && sent.client_secret)
					google.has_client_secret = true;
			}
			let sender = auth.sender;
			if (body.sender === null) sender = null;
			else if (body.sender && typeof body.sender === 'object') {
				const sent = body.sender as Record<string, unknown>;
				validate([
					['sender.from', typeof sent.from === 'string' && sent.from.trim() !== '', 'required'],
					[
						'sender.smtp_host',
						typeof sent.smtp_host === 'string' && /^[a-z0-9.-]+$/i.test(sent.smtp_host),
						'invalid_format'
					],
					['sender.smtp_port', [465, 587, 2525].includes(Number(sent.smtp_port)), 'invalid_format']
				]);
				sender = {
					from: String(sent.from).trim(),
					smtp_host: String(sent.smtp_host).toLowerCase(),
					smtp_port: Number(sent.smtp_port),
					smtp_username: typeof sent.smtp_username === 'string' ? sent.smtp_username : null,
					has_smtp_password:
						(typeof sent.smtp_password === 'string' && sent.smtp_password !== '') ||
						(auth.sender?.has_smtp_password ?? false)
				};
			}
			const enabled = typeof body.enabled === 'boolean' ? body.enabled : auth.enabled;
			validate([
				// People must keep at least one way in, and Google needs its client.
				['methods', !enabled || Object.values(methods).some(Boolean), 'required'],
				[
					'google.client_id',
					!methods.google || (Boolean(google.client_id) && google.has_client_secret),
					'required'
				],
				[
					'signup',
					body.signup === undefined || body.signup === 'open' || body.signup === 'invite_only',
					'invalid_format'
				],
				[
					'custom_domain',
					body.custom_domain === undefined ||
						body.custom_domain === null ||
						(typeof body.custom_domain === 'string' &&
							/^(?=.{4,253}$)([a-z0-9-]+\.)+[a-z]{2,}$/.test(body.custom_domain)),
					'invalid_format'
				]
			]);
			const people = workspaceAuthView(ctx.db, ws.id).users.total;
			const domain = body.custom_domain as string | null | undefined;
			if (domain !== undefined && domain !== (auth.custom_domain?.hostname ?? null) && people > 0)
				fail(409, 'issuer_in_use');
			if (domain === null) auth.custom_domain = null;
			else if (typeof domain === 'string' && domain !== auth.custom_domain?.hostname)
				auth.custom_domain = {
					hostname: domain,
					status: 'pending_dns',
					dns_records: [{ type: 'CNAME', name: domain, value: `${ws.slug}.${AUTH_DOMAIN}` }]
				};
			auth.enabled = enabled;
			auth.methods = methods;
			auth.google = google;
			auth.sender = sender;
			if (body.signup === 'open' || body.signup === 'invite_only') auth.signup = body.signup;
			return json(200, workspaceAuthView(ctx.db, ws.id));
		}
	],
	[
		'GET',
		'/v1/projects/:project/auth',
		(ctx) => {
			const { project, state } = projectState(ctx);
			return json(200, projectAuthView(ctx.db, project, state));
		}
	],
	[
		'PATCH',
		'/v1/projects/:project/auth',
		(ctx) => {
			const { project, state } = projectState(ctx, 'developer');
			authOn(ctx, project.workspace_id);
			if (Array.isArray(ctx.body.disabled_methods)) {
				const off = METHODS.filter((key) => (ctx.body.disabled_methods as unknown[]).includes(key));
				const ws = workspaceAuthOf(ctx.db, project.workspace_id).methods;
				// People must keep at least one way in.
				validate([
					['disabled_methods', METHODS.some((key) => ws[key] && !off.includes(key)), 'required']
				]);
				state.auth.disabled_methods = off;
			}
			const branding = ctx.body.branding as Record<string, unknown> | undefined;
			if (branding && typeof branding === 'object') {
				const name = typeof branding.app_name === 'string' ? branding.app_name.trim() : undefined;
				const accent = typeof branding.accent === 'string' ? branding.accent : undefined;
				const links = (['logo_url', 'terms_url', 'privacy_url'] as const).filter(
					(key) => key in branding
				);
				validate([
					['app_name', name === undefined || (name.length > 0 && name.length <= 60), 'required'],
					['accent', accent === undefined || /^#[0-9a-f]{6}$/i.test(accent), 'invalid_format'],
					...links.map(
						(key) =>
							[
								`branding.${key}`,
								branding[key] === null || isUrl(branding[key], /^https:$/),
								'invalid_format'
							] as [string, boolean, string]
					)
				]);
				if (name !== undefined) state.auth.branding.app_name = name;
				if (accent !== undefined) state.auth.branding.accent = accent.toLowerCase();
				for (const key of links) state.auth.branding[key] = branding[key] as string | null;
			}
			for (const key of ['redirect_uris', 'post_logout_redirect_uris'] as const) {
				const sent = ctx.body[key];
				if (!Array.isArray(sent)) continue;
				validate([[key, sent.length <= 20 && sent.every((u) => isUrl(u)), 'invalid_format']]);
				state.auth[key] = sent as string[];
			}
			return json(200, projectAuthView(ctx.db, project, state));
		}
	],
	[
		'POST',
		'/v1/environments/:environment/auth/secret-key/rotate',
		(ctx) => {
			const { project } = environmentById(ctx, ctx.params.environment ?? '');
			requireRole(ctx, project.workspace_id, 'admin');
			authOn(ctx, project.workspace_id);
			return json(200, {
				secret_key: `oxs_${randomToken(30)}`,
				previous_valid_until: new Date(Date.now() + DAY).toISOString()
			});
		}
	],
	[
		'GET',
		'/v1/projects/:project/users',
		(ctx) => {
			const { project, state } = projectState(ctx, 'developer');
			authOn(ctx, project.workspace_id);
			const search = (ctx.url.searchParams.get('search') ?? '').trim().toLowerCase();
			const status = ctx.url.searchParams.get('status');
			const name = ctx.url.searchParams.get('attribute');
			const wanted = ctx.url.searchParams.get('value');
			const filter = name
				? attributesOf(ctx.db, project, state).find((a) => a.name === name)
				: undefined;
			if (name && !filter)
				fail(422, 'validation_failed', [{ field: 'attribute', code: 'not_found' }]);
			const list = state.users.filter(
				(u) =>
					(!status || u.status === status) &&
					(!search ||
						u.email.startsWith(search) ||
						(u.name ?? '').toLowerCase().startsWith(search) ||
						(u.name ?? '').toLowerCase().includes(` ${search}`)) &&
					(!filter ||
						wanted === null ||
						valueText(valuesOf(ctx.db, project, state, u)[filter.name]) === wanted)
			);
			return json(200, paginate(ctx, list));
		}
	],
	[
		'GET',
		'/v1/workspaces/:workspace/users/:user',
		(ctx) => {
			const { project, state, user } = workspaceUser(ctx, 'developer');
			return json(200, userDetail(ctx.db, project, state, user));
		}
	],
	[
		'PATCH',
		'/v1/workspaces/:workspace/users/:user/attributes',
		(ctx) => {
			const { project, state, user } = workspaceUser(ctx, 'developer');
			const known = attributesOf(ctx.db, project, state);
			const changes = Object.entries(ctx.body) as [string, AttributeValue][];
			validate(
				changes.map(([key, value]) => {
					const target = known.find((a) => a.name === key);
					return [key, Boolean(target) && !valueProblem(target!, value), 'invalid_format'];
				})
			);
			const values = ((state.values ??= {})[user.id] ??= {});
			for (const [key, value] of changes) {
				// `null` goes back to the default.
				if (value === null) delete values[key];
				else values[key] = value;
			}
			return json(200, userDetail(ctx.db, project, state, user));
		}
	],
	[
		'POST',
		'/v1/workspaces/:workspace/users/:user/ban',
		(ctx) => {
			const { user } = workspaceUser(ctx, 'admin');
			const reason = str(ctx.body, 'reason').trim();
			validate([
				['reason', reason.length > 0, 'required'],
				['reason', reason.length <= 200, 'too_long']
			]);
			user.status = 'banned';
			user.banned_reason = reason;
			return json(200, user);
		}
	],
	[
		'POST',
		'/v1/workspaces/:workspace/users/:user/unban',
		(ctx) => {
			const { user } = workspaceUser(ctx, 'admin');
			user.status = 'active';
			user.banned_reason = null;
			return json(200, user);
		}
	],
	[
		'POST',
		'/v1/workspaces/:workspace/users/:user/sessions/revoke',
		(ctx) => {
			const { state, user } = workspaceUser(ctx, 'admin');
			state.signed_out = [...new Set([...(state.signed_out ?? []), user.id])];
			return empty();
		}
	],
	[
		'GET',
		'/v1/workspaces/:workspace/users/:user/export',
		(ctx) => {
			const { project, state, user } = workspaceUser(ctx, 'admin');
			const detail = userDetail(ctx.db, project, state, user);
			return json(200, {
				exported_at: now(),
				user: { ...user, attributes: detail.attributes },
				projects: detail.used_projects,
				consents: detail.used_projects.map((p) => ({ project_id: p.id, granted_at: p.joined_at }))
			});
		}
	],
	[
		'DELETE',
		'/v1/workspaces/:workspace/users/:user',
		(ctx) => {
			const { state, user } = workspaceUser(ctx, 'admin');
			if (str(ctx.body, 'confirm_email') !== user.email) fail(422, 'confirmation_mismatch');
			state.users = state.users.filter((u) => u.id !== user.id);
			if (state.values) delete state.values[user.id];
			return empty();
		}
	],
	[
		'GET',
		'/v1/workspaces/:workspace/attributes',
		(ctx) => {
			const ws = workspaceById(ctx, ctx.params.workspace ?? '');
			return json(200, { data: workspaceAuthOf(ctx.db, ws.id).attributes });
		}
	],
	[
		'POST',
		'/v1/workspaces/:workspace/attributes',
		(ctx) => {
			const ws = workspaceById(ctx, ctx.params.workspace ?? '');
			requireRole(ctx, ws.id, 'admin');
			const auth = workspaceAuthOf(ctx.db, ws.id);
			// A workspace name is seen by every project, so none of them may already use it.
			const taken = [
				...auth.attributes,
				...workspaceProjects(ctx.db, ws.id).flatMap((p) => ctx.db.pillars?.[p.id]?.attributes ?? [])
			];
			const created = newAttribute(ctx, taken, { scope: 'workspace', project_id: null });
			auth.attributes.push(created);
			return json(201, created);
		}
	],
	[
		'GET',
		'/v1/projects/:project/attributes',
		(ctx) => {
			const { project, state } = projectState(ctx);
			return json(200, { data: attributesOf(ctx.db, project, state) });
		}
	],
	[
		'POST',
		'/v1/projects/:project/attributes',
		(ctx) => {
			const { project, state } = projectState(ctx, 'developer');
			const created = newAttribute(ctx, attributesOf(ctx.db, project, state), {
				scope: 'project',
				project_id: project.id
			});
			state.attributes.push(created);
			return json(201, created);
		}
	],
	[
		'PATCH',
		'/v1/attributes/:attribute',
		(ctx) => {
			const { item } = attributeById(ctx, 'developer');
			const body = ctx.body;
			const validation =
				body.validation === undefined
					? item.validation
					: attributeRules(item.type, body.validation);
			const initial = (body.default === undefined ? item.default : body.default) as AttributeValue;
			validate([
				['validation', validation !== undefined, 'invalid_format'],
				[
					'default',
					validation === undefined || !valueProblem({ type: item.type, validation }, initial),
					'invalid_format'
				]
			]);
			if (body.writable_by === 'user' || body.writable_by === 'backend')
				item.writable_by = body.writable_by;
			if (typeof body.include_in_session === 'boolean')
				item.include_in_session = body.include_in_session;
			item.default = initial;
			item.validation = validation ?? {};
			return json(200, item);
		}
	],
	[
		'DELETE',
		'/v1/attributes/:attribute',
		(ctx) => {
			const { item, remove, states } = attributeById(ctx, 'developer');
			if (str(ctx.body, 'confirm_name') !== item.name) fail(422, 'confirmation_mismatch');
			remove();
			for (const state of states)
				for (const values of Object.values(state.values ?? {})) delete values[item.name];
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
		'GET',
		'/v1/projects/:project/subscriptions',
		(ctx) => {
			const { state } = projectState(ctx);
			const status = ctx.url.searchParams.get('status');
			return json(
				200,
				paginate(
					ctx,
					(state.subscriptions ?? []).filter((s) => !status || s.status === status)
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
