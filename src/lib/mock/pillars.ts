// Mock of end-user auth, billing and analytics (development only). Auth follows the contract's
// iteration-5 draft (`auth.md`); billing (iteration 6) is in ./billing; analytics follows the iteration 7 draft
// (`insights.md`). Compute follows its own draft in ./compute. The demo workspace gets projects in
// different states (busy, failing, quiet, empty); a project created by hand starts empty.
import type {
	Analytics,
	AnalyticsRange,
	AnalyticsSettings,
	AnalyticsTotals
} from '#lib/features/analytics/api.js';
import type {
	BillingSettings,
	Connection,
	Entitlement,
	Payment,
	PaymentDetail,
	PaymentMethod,
	PaymentStatus,
	Product,
	Provider,
	Subscription
} from '#lib/features/billing/api.js';
import type {
	Attribute,
	AttributeRules,
	AttributeValue,
	AuthBranding,
	ProjectApiAuth,
	ProjectAuth,
	SignInMethod,
	SenderDns,
	SenderDnsCheck,
	WorkspaceAuth
} from '#lib/features/enduser/api.js';
import type { SignInProvider } from '#lib/features/enduser/providers.js';
import type { InstanceSignIn } from '#lib/features/instance/sign-in.js';
import type {
	Account,
	AccountDetail,
	AccountEvent,
	EndUserBan,
	WayIn
} from '#lib/features/enduser/accounts.js';
import type { Person, PersonDetail } from '#lib/features/enduser/people.js';
import { safePattern, valueProblem, valueText } from '#lib/features/enduser/values.js';
import { computeOf } from './compute';
import { hosts } from './hosts';
import { projectRef } from './ref';
import {
	EMAIL,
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
import { connection } from './billing';
import { shop } from './sample';
import { randomToken, uuid, type MockDb, type MockProject } from './db';

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
const iso = (msAgo: number) => new Date(Date.now() - msAgo).toISOString();

/**
 * An account as the mock stores it. The project's ban is `status` + `banned_*`; the workspace's
 * ban of the person is in `MockWorkspaceAuth.person_bans`. Views: `accountView`, `personView`.
 */
export type MockUser = {
	id: string;
	/** Anonymous accounts keep a made-up one, never shown. */
	email: string;
	email_verified: boolean;
	name: string | null;
	picture_url: string | null;
	status: 'active' | 'banned';
	banned_reason: string | null;
	banned_until?: string | null;
	banned_at?: string | null;
	anonymous?: boolean;
	methods: string[];
	projects: number;
	joined_at: string;
	created_at: string;
	last_seen_at: string | null;
	/** When the newest invitation went out, while it is not accepted. */
	invited_at?: string | null;
};

export type MockPillars = {
	/** What the project adds to the workspace's sign-in. */
	auth: {
		disabled_methods: SignInMethod[];
		branding: AuthBranding;
		redirect_uris: string[];
		post_logout_redirect_uris: string[];
		/** The API host's settings that were changed from their defaults. */
		api_auth?: Partial<Omit<ProjectApiAuth, 'passkeys'>>;
		/** Passkeys in the app, and the domain that they are bound to. */
		passkeys?: { enabled: boolean; rp_id: string | null };
	};
	users: MockUser[];
	/** Project-scope definitions; the workspace's are in `MockWorkspaceAuth`. */
	attributes: Attribute[];
	/** People signed out everywhere since they were last seen. */
	signed_out?: string[];
	/** Accounts whose second step and passkeys an admin took away. */
	step_reset?: string[];
	/** Sessions ended one by one, by account (draft). */
	ended_sessions?: Record<string, string[]>;
	/** Attribute values by user id, then attribute name. Missing = the attribute's default. */
	values?: Record<string, Record<string, AttributeValue>>;
	/** The project's own payment connections; none = the workspace's apply. */
	connections: Connection[];
	billing: Omit<BillingSettings, 'project_id' | 'reference_prefix' | 'locked'>;
	products: Product[];
	payments: MockPayment[];
	subscriptions?: Subscription[];
	/** Access granted or revoked by hand, by user id. */
	access?: Record<string, { granted: Entitlement[]; revoked: string[] }>;
	/** Start of payment references, which is how the platform tells projects apart (BL-06). */
	reference_prefix: string;
	/** Visitors on an ordinary day; 0 = the script was never installed. */
	traffic: number;
	analytics: {
		enabled: boolean;
		time_zone: string;
		excluded_paths: string[];
		erased_at?: number;
	};
	seed: number;
};

/** A payment with what only its detail shows: the review and the refund made by hand. */
export type MockPayment = Payment & {
	review?: NonNullable<PaymentDetail['review']>;
	refund_reason?: string;
	refunded_at?: string;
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
	/** How often each sender's DNS records were looked up (the mock finds more the second time). */
	sender_dns_looks?: Record<string, number>;
	/** The workspace's bans of people, by person id. */
	person_bans?: Record<string, { reason: string; until: string | null; at: string }>;
	/** People signed out of the workspace's sign-in pages. */
	person_signed_out?: string[];
	/** Providers besides Google (which keeps `methods.google` and `google`), by key. */
	providers?: Record<string, MockProvider>;
	/** Mail the person when they sign in from a new device (not yet in the contract). */
	notify_new_device?: boolean;
	/** What apps may do with each provider (auth.md A6), by key; absent: the defaults. */
	apps?: Record<string, MockProviderApps>;
};

export type MockProviderApps = {
	extra_client_ids: string[];
	id_token_without_nonce: boolean;
	app_scopes: string[];
	app_tokens: boolean;
};
const NO_APPS: MockProviderApps = {
	extra_client_ids: [],
	id_token_without_nonce: false,
	app_scopes: [],
	app_tokens: false
};
/** The presets that sign ID tokens (contract `SignInProvider.protocol`). */
const OIDC_PRESETS = new Set(['google', 'apple', 'microsoft', 'linkedin']);
const PROVIDER_KEY =
	/^(google|apple|github|microsoft|facebook|discord|x|linkedin|custom-[a-z0-9-]{1,30})$/;
export type MockProvider = {
	enabled: boolean;
	client_id: string | null;
	has_client_secret: boolean;
	/** Apple: the team and the key that sign its client secret, and whether the key is stored. */
	team_id?: string | null;
	key_id?: string | null;
	has_private_key?: boolean;
	tenant?: string | null;
	/** A custom record's own fields (name, kind, issuer, endpoints, scopes, claims, email_trust). */
	custom?: Record<string, unknown>;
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
		connections: [],
		billing: {
			currency: 'IDR',
			legal_name: null,
			legal_address: null,
			receipt_footer: null,
			allow_test_in_production: false
		},
		products: [],
		payments: [],
		reference_prefix: 'ORD',
		traffic: 0,
		analytics: { enabled: true, time_zone: 'Asia/Jakarta', excluded_paths: [] },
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
function people(rand: () => number, count: number): MockUser[] {
	const users: MockUser[] = [];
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
		// More states, without another draw (the rest of the demo stays as it
		// was): some never confirmed their address, one is banned for a week.
		if (user && i % 9 === 4) user.email_verified = false;
		if (user && i === 6) {
			user.status = 'banned';
			user.banned_reason = 'Spam';
			user.banned_until = new Date(Date.now() + 7 * DAY).toISOString();
		}
		if (user && i % 23 === 11) {
			user.anonymous = true;
			user.email_verified = false;
			user.name = null;
			user.methods = [];
		}
	}
	return users.sort((a, b) => b.created_at.localeCompare(a.created_at));
}

/**
 * Some people use more than one of the workspace's apps: the first `count` accounts of `to` take
 * the address and name of a confirmed account of `from`, so they belong to the same person.
 */
function shareAddresses(from: MockUser[] | undefined, to: MockUser[], count: number): void {
	const confirmed = (from ?? []).filter((u) => u.email_verified && u.status !== 'banned');
	for (let k = 0; k < count; k += 1) {
		const source = confirmed[k * 2];
		const target = to[k];
		if (!source || !target) return;
		target.email = source.email;
		target.name = source.name;
		target.email_verified = true;
		// An address makes it an account like the others.
		if (target.anonymous) {
			delete target.anonymous;
			target.methods = ['email_code'];
		}
	}
}

const PRICES = [49_000, 99_000, 149_000, 25_000, 50_000, 100_000];

/** People on a subscription product: most paid up, a few about to lapse, some gone (BL-08). */
function subscribers(
	state: MockPillars,
	rand: () => number,
	count: number,
	ids: { project: string; environment: string }
): void {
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
			project_id: ids.project,
			environment_id: ids.environment,
			status,
			customer_email: user.email,
			user_id: user.id,
			product_id: plan.id,
			product_name: plan.name,
			amount: plan.amount ?? 0,
			currency: plan.currency,
			interval: plan.interval,
			started_at: iso((renewals + 1) * period - left),
			current_period_end: iso(-left),
			reminder_sent_at: left < 7 * DAY ? iso(7 * DAY - left) : null,
			canceled_at: status === 'canceled' ? iso(-left + 3 * DAY) : null,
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
	reviews: number,
	ids: { project: string; environment: string },
	/** When and how each payment went, instead of chance (the calm shop of `sample.ts`). */
	plan?: (i: number) => { ago: number; status: PaymentStatus }
): void {
	const prefix = state.reference_prefix;
	let receipts = 0;
	for (let i = 0; i < count; i += 1) {
		const planned = plan?.(i);
		const ago = planned?.ago ?? rand() ** 1.6 * 30 * DAY + 5 * MIN;
		const roll = rand();
		let status: PaymentStatus =
			planned?.status ??
			(roll < 0.78 ? 'paid' : roll < 0.86 ? 'pending' : roll < 0.93 ? 'expired' : 'failed');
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
		const manual = method === 'manual_transfer';
		const paid = status === 'paid';
		const amount = product?.amount ?? PRICES[Math.floor(rand() * PRICES.length)];
		// Now and then a customer got part of their money back.
		const refunded = paid && !planned && rand() < 0.04 ? Math.round(amount / 2) : 0;
		state.payments.push({
			id: uuid(Date.now() - ago),
			project_id: ids.project,
			environment_id: ids.environment,
			reference,
			status: refunded ? 'partially_refunded' : status,
			mode: 'live',
			amount,
			unique_code: manual ? 1 + Math.floor(rand() * 998) : null,
			refunded_amount: refunded,
			currency: 'IDR',
			method,
			provider: manual ? 'manual' : provider,
			provider_ref: manual ? null : `${provider}-${Math.floor(rand() * 1e9)}`,
			product_id: product?.id ?? uuid(),
			product_name: product?.name ?? 'Order',
			kind: product?.kind ?? 'one_time',
			user_id: user?.id ?? null,
			customer_email: user?.email ?? null,
			has_proof: manual && status !== 'pending',
			receipt_number: paid
				? `${prefix}/${new Date().getFullYear()}/${String((receipts += 1)).padStart(5, '0')}`
				: null,
			created_at: iso(ago),
			// A planned checkout lasts an hour, so one left this morning has expired by now.
			expires_at: iso(planned ? ago - HOUR : ago - DAY),
			paid_at: paid ? iso(ago - 4 * MIN) : null,
			...(refunded ? { refund_reason: 'Half returned', refunded_at: iso(ago / 2) } : {})
		});
	}
	state.payments.sort((a, b) => b.created_at.localeCompare(a.created_at));
}

function product(
	key: string,
	name: string,
	kind: Product['kind'],
	amount: number,
	extra: Partial<Product> = {}
): Product {
	return {
		id: uuid(Date.now() - 40 * DAY - amount),
		project_id: '',
		key,
		name,
		description: null,
		kind,
		currency: 'IDR',
		amount,
		interval: kind === 'subscription' ? 'month' : null,
		entitlement: null,
		access_days: null,
		grace_days: 0,
		top_up:
			kind === 'top_up'
				? {
						ledger: 'credits',
						credit: amount / 100,
						rate: null,
						min_amount: null,
						max_amount: null
					}
				: null,
		active: true,
		price_version: 1,
		created_at: iso(40 * DAY),
		updated_at: iso(40 * DAY),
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
		writers: extra.scope === 'workspace' ? [] : null,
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
	db.workspace_connections = {};
	const named = (name: string) => db.projects.find((p) => p.name === name);
	const production = (projectId: string) =>
		db.environments.find((e) => e.project_id === projectId && e.kind === 'production')?.id ?? '';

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
		// GitHub was set up once and is off for now.
		auth.providers = {
			github: { enabled: false, client_id: 'Iv23liQ4mZ8wXk2pT9aB', has_client_secret: true }
		};
		// `plan` is written by every project's backend; `locale` only by people in the console.
		auth.attributes = [
			attribute('plan', {
				type: 'enum',
				include_in_session: true,
				scope: 'workspace',
				default: 'free',
				validation: { options: ['free', 'pro', 'team'] },
				writers: workspaceProjects(db, storefront.workspace_id).map((p) => p.id)
			}),
			attribute('locale', {
				scope: 'workspace',
				default: 'id',
				validation: { max_length: 5 }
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
			// A guest has not signed up for anything yet; the same draws keep the others unchanged.
			if (user.anonymous) continue;
			if (Object.keys(values).length > 0) state.values[user.id] = values;
		}
		state.products = [
			product('pro_monthly', 'Pro', 'subscription', 99_000, {
				entitlement: 'pro',
				grace_days: 3,
				price_version: 2
			}),
			product('credits_500', 'Top-up 50.000', 'top_up', 50_000),
			product('gift_card', 'Gift card', 'one_time', 149_000, {
				entitlement: 'gift',
				access_days: 365
			}),
			product('starter_monthly', shop() ? 'Starter' : 'Starter (old)', 'subscription', 49_000, {
				active: false,
				entitlement: 'starter'
			})
		].map((item) => ({ ...item, project_id: storefront.id }));
		const ids = { project: storefront.id, environment: production(storefront.id) };
		if (shop()) {
			// About 140 payments in 30 days, a few more each week; 3 failed, one checkout left to expire.
			const failed = new Set([41, 88, 121]);
			sales(state, rand, 'midtrans', 144, 0, ids, (i) => ({
				ago: 30 * DAY * (i / 144) ** 1.15 + 5 * MIN + (i % 3) * 7 * MIN,
				status: i === 4 ? 'expired' : failed.has(i) ? 'failed' : 'paid'
			}));
		} else sales(state, rand, 'midtrans', 120, 0, ids);
		subscribers(state, rand, 23, ids);
		state.billing.legal_name = 'PT Acme Niaga';
		state.billing.legal_address = 'Jl. Merdeka 12, Bandung';
		// The workspace pays through Midtrans; a workspace made by hand has no connection yet.
		(db.workspace_connections ??= {})[storefront.workspace_id] = [
			connection('workspace', 'midtrans', 'live', { updated_at: iso(60 * DAY) }),
			connection('workspace', 'midtrans', 'test', { updated_at: iso(60 * DAY) })
		];
		state.traffic = 480;
	}

	// Checkout: manual transfers waiting for someone.
	const checkout = named('Checkout');
	if (checkout) {
		const rand = random(23);
		const state = (db.pillars[checkout.id] = emptyPillars(checkout, 23));
		state.reference_prefix = 'CO';
		// Checkout pays by order number: it signs people in by email code only.
		state.auth.disabled_methods = ['google'];
		state.users = people(rand, 18);
		shareAddresses(storefront && db.pillars[storefront.id]?.users, state.users, 5);
		state.products = [
			{ ...product('order', 'Order', 'one_time', 100_000), project_id: checkout.id }
		];
		state.connections = [
			connection('project', 'manual', 'live', {
				bank: { name: 'BCA', account_number: '8830 1234 567', account_holder: 'PT Acme Niaga' },
				updated_at: iso(12 * DAY)
			})
		];
		sales(state, rand, 'manual', 26, 3, {
			project: checkout.id,
			environment: production(checkout.id)
		});
		state.traffic = 90;
	}

	// Search: a handful of users, nothing else yet (no script, no products).
	const search = named('Search');
	if (search) {
		const rand = random(37);
		const state = (db.pillars[search.id] = emptyPillars(search, 37));
		state.users = people(rand, 5);
		shareAddresses(storefront && db.pillars[storefront.id]?.users, state.users, 2);
	}
	// "Billing API" stays empty: the first-run state of every pillar.
}

// ------------------------------------------------------------------ views

/**
 * The providers as `GET /v1/workspaces/{id}/auth` lists them: Google first (its own fields), then
 * the others by key; no secret, `has_*` instead; what apps may do with each.
 */
function providerViews(auth: MockWorkspaceAuth, issuer: string | null) {
	const callback = (key: string) => (issuer ? `${issuer}/signin/${key}/callback` : null);
	const view = (key: string, p: MockProvider): SignInProvider => ({
		key,
		enabled: p.enabled,
		client_id: p.client_id,
		has_client_secret: p.has_client_secret,
		redirect_uri: callback(key),
		...(key === 'apple'
			? {
					apple: {
						team_id: p.team_id ?? null,
						key_id: p.key_id ?? null,
						has_private_key: p.has_private_key ?? false
					}
				}
			: {}),
		...(key === 'microsoft' ? { microsoft: { tenant: p.tenant ?? 'common' } } : {}),
		// A custom record as stored (name, kind, issuer, endpoints, scopes, claims, email_trust).
		...(p.custom as Partial<SignInProvider> | undefined),
		protocol: key.startsWith('custom-')
			? ((p.custom?.kind as SignInProvider['kind']) ?? 'oidc')
			: OIDC_PRESETS.has(key)
				? 'oidc'
				: 'oauth2',
		...NO_APPS,
		...auth.apps?.[key]
	});
	const google = { enabled: auth.methods.google, ...auth.google };
	const others = Object.entries(auth.providers ?? {}).sort(([a], [b]) => a.localeCompare(b));
	return [view('google', google), ...others.map(([key, p]) => view(key, p))];
}

const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);

function userCounts(users: MockUser[]): ProjectAuth['users'] {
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

const AWAY = ['database', 'router', 'refused'] as const;
/**
 * Sign-in readiness. Ready as soon as it is on, unless the session says otherwise
 * (`oxarium-mock-signin-state` = "preparing:creating_database", "failed:schema_failed", …);
 * "away:database" (or `router`, `refused`): ready, but nobody can sign in for 18 minutes now.
 */
function signInState(
	enabled: boolean
): Pick<WorkspaceAuth, 'state' | 'state_reason' | 'unavailable'> {
	if (!enabled) return { state: null, state_reason: null, unavailable: null };
	const [state, reason] = (
		typeof sessionStorage === 'undefined'
			? ''
			: (sessionStorage.getItem('oxarium-mock-signin-state') ?? '')
	).split(':');
	if (state === 'preparing' || state === 'failed')
		return {
			state,
			state_reason: (reason || null) as WorkspaceAuth['state_reason'],
			unavailable: null
		};
	const away = state === 'away' ? AWAY.find((known) => known === reason) : undefined;
	return {
		state: 'ready',
		state_reason: null,
		unavailable: away ? { since: iso(18 * MIN), reason: away } : null
	};
}

/** Where the project's production answers: its name under the apps' domain, and its own domains. */
function productionHosts(state: MockPillars, project: MockProject): string[] {
	const own = state.auth.redirect_uris
		.map((uri) => new URL(uri))
		.filter((url) => url.protocol === 'https:')
		.map((url) => url.hostname);
	return [...new Set([...own, `${project.slug}.${hosts.apps}`])];
}

/** Whose end users cannot sign in now: what the session says, for each workspace with sign-in. */
export function instanceSignIn(db: MockDb): InstanceSignIn {
	const on = db.workspaces.filter((ws) => workspaceAuthOf(db, ws.id).enabled);
	const { unavailable } = signInState(true);
	return {
		workspaces: on.length,
		unavailable: unavailable
			? on.map((ws) => ({ workspace_id: ws.id, workspace_name: ws.name, ...unavailable }))
			: []
	};
}

function workspaceAuthView(db: MockDb, workspaceId: string): WorkspaceAuth {
	const ws = db.workspaces.find((w) => w.id === workspaceId);
	const auth = workspaceAuthOf(db, workspaceId);
	const issuer = auth.enabled ? `https://${ws?.slug ?? 'workspace'}.${hosts.auth}` : null;
	return {
		workspace_id: workspaceId,
		enabled: auth.enabled,
		slug: ws?.slug ?? 'workspace',
		issuer,
		login_url: issuer,
		custom_domain: auth.custom_domain,
		signup: auth.signup,
		methods: db.installed ? auth.methods : { passkey: false, ...auth.methods },
		google: { ...auth.google, redirect_uri: issuer ? `${issuer}/signin/google/callback` : null },
		providers: providerViews(auth, issuer),
		notify_new_device: auth.notify_new_device ?? false,
		sender: auth.sender
			? { source: 'workspace', ...auth.sender }
			: {
					source: 'instance',
					// The instance's own address, as the backend says it.
					from: `Oxarium <no-reply@${INSTANCE_MAIL_DOMAIN}>`,
					smtp_host: null,
					smtp_port: null,
					smtp_username: null,
					has_smtp_password: false
				},
		users: userCounts(
			workspaceProjects(db, workspaceId).flatMap((p) => db.pillars?.[p.id]?.users ?? [])
		),
		...signInState(auth.enabled)
	};
}

function projectAuthView(db: MockDb, project: MockProject, state: MockPillars): ProjectAuth {
	const ws = workspaceAuthView(db, project.workspace_id);
	const off = new Set(state.auth.disabled_methods);
	const clientId = `oxc_${project.id.replace(/-/g, '').slice(0, 20)}`;
	const api = ws.enabled ? `https://${projectRef(project)}.${hosts.api}` : null;
	return {
		project_id: project.id,
		enabled: ws.enabled,
		state: ws.state ?? null,
		state_reason: ws.state_reason ?? null,
		unavailable: ws.unavailable,
		login_url: ws.issuer ? `${ws.issuer}/signin?client_id=${clientId}` : null,
		// What an app pastes into its client: the API host (a label of its own) and the public key.
		// The released server does not send it yet.
		...(db.installed
			? {}
			: {
					api: {
						url: api,
						// The server answers the project's ref (10 characters).
						publishable_key: projectRef(project)
					}
				}),
		methods: {
			google: ws.methods.google && !off.has('google'),
			email_code: ws.methods.email_code && !off.has('email_code'),
			password: ws.methods.password && !off.has('password'),
			// The released server serves no passkeys yet.
			...(db.installed ? {} : { passkey: ws.methods.passkey === true && !off.has('passkey') })
		},
		disabled_methods: state.auth.disabled_methods,
		branding: state.auth.branding,
		oidc: {
			// Production's, below the project's API host. The released server has the workspace's.
			issuer: api && !db.installed ? `${api}/auth/v1` : ws.issuer,
			client_id: clientId,
			redirect_uris: state.auth.redirect_uris,
			automatic_redirect_uris: [`https://${project.slug}.${hosts.apps}/auth/callback`],
			post_logout_redirect_uris: state.auth.post_logout_redirect_uris
		},
		users: userCounts(state.users),
		// The API host's settings (auth.md "Phase A client calls"), at their defaults.
		api_auth: {
			signup: null,
			confirm_email: true,
			anonymous: false,
			manual_linking: false,
			secure_password_change: false,
			password_min_length: 10,
			email_link: null,
			...state.auth.api_auth,
			...(db.installed
				? {}
				: {
						passkeys: {
							enabled: false,
							rp_id: null,
							...state.auth.passkeys,
							rp_ids: productionHosts(state, project)
						}
					})
		}
	};
}

const PAGES = ['/', '/products', '/products/kopi-arabika', '/cart', '/checkout', '/blog', '/about'];
const SOURCES = ['Direct', 'google.com', 'instagram.com', 'tiktok.com', 'wa.me', 'facebook.com'];
const CAMPAIGNS = ['harbolnas', 'ramadan-sale', 'newsletter-12', 'influencer-ayu'];
const EVENTS = ['add_to_cart', 'checkout_started', 'signup', 'search', 'share'];
const SCRIPT_TAG = '<script defer src="/_oxarium/a.js"></' + 'script>';

function share(total: number, names: string[], rand: () => number) {
	let left = total;
	return names
		.map((name, i) => {
			const part = i === names.length - 1 ? left : Math.round(left * (0.3 + rand() * 0.25));
			left -= part;
			return {
				key: name,
				visitors: Math.max(0, part),
				pageviews: Math.round(Math.max(0, part) * 2.6)
			};
		})
		.filter((item) => item.visitors > 0)
		.sort((a, b) => b.visitors - a.visitors);
}

/**
 * When the mock's hourly count of users and revenue last ran: 20 minutes ago, or as many hours
 * ago as a test says (`sessionStorage['oxarium-mock-numbers-age-h']`: one number for both, or
 * `auth,billing`), to show a count that is behind.
 */
function countedAt(of: 'auth' | 'billing'): string {
	const said =
		typeof sessionStorage === 'undefined'
			? null
			: sessionStorage.getItem('oxarium-mock-numbers-age-h');
	const [auth, billing = auth] = (said ?? '').split(',');
	const hours = Number(of === 'auth' ? auth : billing) || 1 / 3;
	return new Date(Date.now() - hours * HOUR).toISOString();
}

function analyticsView(
	state: MockPillars,
	ids: { project: string; environment: string; slug: string },
	range: AnalyticsRange
): Analytics {
	const hourly = range === '24h';
	const buckets = hourly ? 24 : range === '7d' ? 7 : range === '30d' ? 30 : 90;
	const step = hourly ? HOUR : DAY;
	const end = hourly ? new Date().setMinutes(0, 0, 0) : new Date().setHours(0, 0, 0, 0);
	// One value per bucket of absolute time, so the same day shows the same number in every range.
	const visitorsAt = (at: number) => {
		if (state.traffic === 0 || at < (state.analytics.erased_at ?? 0)) return 0;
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
			visits: Math.round(visitors * 1.3),
			new_users: state.users.filter((u) => within(from, to)(u.joined_at)).length,
			active_users: state.users.filter((u) => within(from, to)(u.last_seen_at)).length,
			revenue: sum(paid.map((p) => p.amount)),
			signup_conversion:
				visitors > 0
					? Math.min(1, state.users.filter((u) => within(from, to)(u.joined_at)).length / visitors)
					: null,
			purchase_conversion:
				visitors > 0 ? Math.min(1, new Set(paid.map((p) => p.user_id)).size / visitors) : null
		};
	};
	const edge = end + step;
	const current = totals(sum(series.map((p) => p.visitors)), edge - span, edge);
	const rand = random(state.seed + buckets);
	return {
		project_id: ids.project,
		environment_id: ids.environment,
		range,
		time_zone: state.analytics.time_zone,
		currency: state.billing.currency,
		enabled: state.analytics.enabled,
		receiving: state.traffic > 0 && current.visitors > 0,
		script_tag: SCRIPT_TAG,
		numbers_as_of: { auth: countedAt('auth'), billing: countedAt('billing') },
		// A day over the exact-counting cap is an estimate: only the busiest demo project has one.
		estimated: !hourly && state.traffic >= 400 && buckets >= 30,
		series,
		totals: current,
		// Active users of an earlier period are not kept (insights.md, AN-02): always null.
		previous: { ...totals(sum(before), edge - 2 * span, edge - span), active_users: null },
		pages: share(current.visitors, PAGES, rand),
		referrers: share(current.visitors, SOURCES, rand),
		campaigns: share(Math.round(current.visitors * 0.22), CAMPAIGNS, rand),
		events: share(Math.round(current.visitors * 0.31), EVENTS, rand)
	};
}

/**
 * The WS-06 parts of the workspace summary, as the backend builds them (insights.md "Workspace
 * summary"): the workspace's users while sign-in is on, production revenue per currency over the
 * last `days` days and the days before (largest first), and each project's production traffic.
 * Billing numbers are as old as the last count (`as_of`).
 */
export function workspaceNumbers(db: MockDb, workspaceId: string, days: 7 | 30) {
	const auth = workspaceAuthOf(db, workspaceId);
	const edge = new Date().setHours(0, 0, 0, 0) + DAY;
	const within = (from: number, to: number) => (iso: string | null) =>
		iso !== null && Date.parse(iso) >= from && Date.parse(iso) < to;
	const lines = workspaceProjects(db, workspaceId)
		.slice()
		.sort((a, b) => a.name.localeCompare(b.name))
		.map((project) => {
			const state = pillarsOf(db, project);
			const production = db.environments.find(
				(e) => e.project_id === project.id && e.kind === 'production'
			);
			const net = (from: number, to: number) =>
				sum(
					state.payments
						.filter(
							(p) =>
								p.environment_id === production?.id &&
								['paid', 'partially_refunded'].includes(p.status) &&
								within(from, to)(p.paid_at)
						)
						.map((p) => p.amount - p.refunded_amount)
				);
			const amount = net(edge - days * DAY, edge);
			const previous = net(edge - 2 * days * DAY, edge - days * DAY);
			const traffic = production
				? analyticsView(
						state,
						{ project: project.id, environment: production.id, slug: project.slug },
						days === 7 ? '7d' : '30d'
					).totals
				: null;
			return {
				project,
				users: state.users,
				// A project with no paid volume has no currency of its own.
				currency: amount !== 0 || previous !== 0 ? state.billing.currency : null,
				amount,
				previous,
				visitors: traffic?.visitors ?? 0,
				pageviews: traffic?.pageviews ?? 0
			};
		});
	const people = lines.flatMap((line) => line.users);
	const currencies = [...new Set(lines.flatMap((line) => line.currency ?? []))];
	return {
		range: days === 7 ? ('7d' as const) : ('30d' as const),
		users: auth.enabled
			? {
					total: people.length,
					new: people.filter((u) => within(edge - days * DAY, edge)(u.joined_at)).length,
					active: people.filter((u) => within(edge - days * DAY, edge)(u.last_seen_at)).length
				}
			: null,
		revenue: currencies
			.map((currency) => {
				const of = lines.filter((line) => line.currency === currency);
				return {
					currency,
					amount: sum(of.map((line) => line.amount)),
					previous: sum(of.map((line) => line.previous))
				};
			})
			.sort((a, b) => b.amount - a.amount),
		traffic: {
			visitors: sum(lines.map((line) => line.visitors)),
			pageviews: sum(lines.map((line) => line.pageviews))
		},
		as_of: countedAt('billing'),
		by_project: lines.map((line) => ({
			project_id: line.project.id,
			name: line.project.name,
			users: auth.enabled ? line.users.length : null,
			revenue: line.amount,
			currency: line.currency,
			visitors: line.visitors,
			pageviews: line.pageviews
		}))
	};
}

function analyticsSettings(projectId: string, state: MockPillars): AnalyticsSettings {
	return {
		project_id: projectId,
		enabled: state.analytics.enabled,
		time_zone: state.analytics.time_zone,
		excluded_paths: state.analytics.excluded_paths,
		script_tag: SCRIPT_TAG
	};
}

function validZone(zone: string): boolean {
	try {
		new Intl.DateTimeFormat('en', { timeZone: zone });
		return zone.length <= 64;
	} catch {
		return false;
	}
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
const METHODS = ['google', 'email_code', 'password', 'passkey'] as const;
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
	user: MockUser
): Record<string, AttributeValue> {
	const stored = state.values?.[user.id] ?? {};
	return Object.fromEntries(
		attributesOf(db, project, state).map((a) => [a.name, stored[a.name] ?? a.default])
	);
}

/** A ban that has not ended. */
const activeBan = <T extends { until: string | null }>(ban: T | null | undefined): T | null =>
	ban && (ban.until === null || Date.parse(ban.until) > Date.now()) ? ban : null;

/** The project's own ban of an account. */
function projectBanOf(user: MockUser): EndUserBan | null {
	if (user.status !== 'banned') return null;
	return activeBan({
		reason: user.banned_reason,
		until: user.banned_until ?? null,
		everywhere: false,
		at: user.banned_at ?? user.last_seen_at ?? user.created_at
	});
}

type MockPerson = {
	id: string;
	name: string | null;
	email: string;
	created_at: string;
	last_seen_at: string | null;
	accounts: { project: MockProject; user: MockUser }[];
};

/** The workspace's people: one per confirmed address, with its accounts, newest first. */
function peopleOf(db: MockDb, workspaceId: string): MockPerson[] {
	const byEmail = new Map<string, MockPerson>();
	for (const project of workspaceProjects(db, workspaceId)) {
		for (const user of db.pillars?.[project.id]?.users ?? []) {
			if (!user.email_verified || user.anonymous) continue;
			const person = byEmail.get(user.email);
			if (!person) {
				byEmail.set(user.email, {
					id: user.id,
					name: user.name,
					email: user.email,
					created_at: user.created_at,
					last_seen_at: user.last_seen_at,
					accounts: [{ project, user }]
				});
				continue;
			}
			person.accounts.push({ project, user });
			person.name ??= user.name;
			if (user.created_at < person.created_at) person.created_at = user.created_at;
			if (user.last_seen_at && (!person.last_seen_at || user.last_seen_at > person.last_seen_at))
				person.last_seen_at = user.last_seen_at;
		}
	}
	return [...byEmail.values()].sort((a, b) => b.created_at.localeCompare(a.created_at));
}

const personOfAccount = (db: MockDb, project: MockProject, user: MockUser) =>
	user.email_verified && !user.anonymous
		? (peopleOf(db, project.workspace_id).find((p) => p.email === user.email) ?? null)
		: null;

/** The workspace's ban of a person: every project, and the ones they join later. */
function personBanOf(
	db: MockDb,
	workspaceId: string,
	person: MockPerson | null
): EndUserBan | null {
	const ban = person ? workspaceAuthOf(db, workspaceId).person_bans?.[person.id] : undefined;
	return activeBan(ban ? { ...ban, everywhere: true } : null);
}

/** An account as the project's list gives it. The person's ban shows first: it is the wider one. */
function accountView(db: MockDb, project: MockProject, user: MockUser): Account {
	const ban =
		personBanOf(db, project.workspace_id, personOfAccount(db, project, user)) ?? projectBanOf(user);
	return {
		id: user.id,
		email: user.anonymous ? null : user.email,
		email_confirmed_at: user.email_verified ? (user.joined_at ?? user.created_at) : null,
		invitation:
			user.invited_at && !user.email_verified
				? {
						sent_at: user.invited_at,
						expires_at: new Date(Date.parse(user.invited_at) + 7 * DAY).toISOString()
					}
				: null,
		phone: null,
		name: user.name,
		picture_url: user.picture_url,
		status: ban
			? 'banned'
			: user.anonymous
				? 'anonymous'
				: user.email_verified
					? 'active'
					: 'unconfirmed',
		ban,
		methods: user.methods,
		joined_at: user.joined_at ?? user.created_at,
		last_seen_at: user.last_seen_at
	};
}

const BROWSERS = [
	['Chrome', 'macOS'],
	['Safari', 'iOS'],
	['Firefox', 'Windows']
] as const;

/**
 * One account in full: ways in with who set them, open sessions, what happened, metadata and its
 * person. Drawn from the account itself, so the same account always reads the same.
 */
function accountDetailView(
	db: MockDb,
	project: MockProject,
	state: MockPillars,
	user: MockUser
): AccountDetail {
	const index = state.users.findIndex((u) => u.id === user.id);
	const created = Date.parse(user.created_at);
	const between = (share: number) =>
		new Date(created + (Date.now() - created) * share).toISOString();
	const recent = Boolean(
		user.last_seen_at && Date.now() - Date.parse(user.last_seen_at) < 14 * DAY
	);
	// Nobody vouched for the password, and the address's owner later proved it with Google.
	const passwordEnded =
		user.methods.includes('google') && user.email_verified && (index === 0 || index % 5 === 2);
	const ways = user.methods.map((kind): WayIn => ({
		id: `${user.id}-${kind}`,
		kind,
		detail: kind === 'google' ? user.email : null,
		set_by: kind === 'email_code' ? null : 'user',
		created_at: user.created_at,
		last_used_at: user.last_seen_at
	}));
	// Every seventh account has a passkey and a second step, until an admin resets them.
	// Their owner once called a new password not theirs: what came after it went, and only the
	// authenticator app of that time is still there.
	const reported = index % 7 === 3;
	const stepped = reported && !state.step_reset?.includes(user.id);
	if (stepped)
		ways.push({
			id: `${user.id}-passkey`,
			kind: 'passkey',
			detail: 'MacBook Pro',
			set_by: 'user',
			created_at: between(0.5),
			last_used_at: user.last_seen_at
		});
	const ended = state.ended_sessions?.[user.id] ?? [];
	const open =
		user.status === 'banned' || !recent || state.signed_out?.includes(user.id)
			? 0
			: 1 + (user.email.length % 2);
	const sessions = BROWSERS.slice(0, open)
		.map(([browser, os], k) => ({
			id: `${user.id}-s${k}`,
			browser,
			os,
			created_at: between(0.7 + 0.1 * k),
			last_active_at: user.last_seen_at ?? between(0.9)
		}))
		.filter((session) => !ended.includes(session.id));
	const person = personOfAccount(db, project, user);
	const events: AccountEvent[] = [
		...(user.status === 'banned'
			? [
					{
						id: 'e-ban',
						kind: 'banned' as const,
						at: user.banned_at ?? between(0.95),
						by: 'admin' as const
					}
				]
			: []),
		...(passwordEnded
			? [{ id: 'e-pw', kind: 'password_ended' as const, at: between(0.5), way: 'google' }]
			: []),
		...(person
			? [{ id: 'e-join', kind: 'joined' as const, at: between(passwordEnded ? 0.49 : 0.01) }]
			: []),
		...(reported
			? [
					{
						id: 'e-not-me',
						kind: 'not_me' as const,
						at: between(0.62),
						by: 'user' as const,
						about: 'password_changed' as const,
						changed_at: between(0.59)
					},
					{
						id: 'e-gone',
						kind: 'password_ended' as const,
						at: between(0.62),
						by: 'user' as const
					}
				]
			: []),
		...ways
			.filter((way) => way.created_at !== user.created_at)
			.map((way) => ({
				id: `e-${way.kind}`,
				kind: 'way_added' as const,
				at: way.created_at ?? user.created_at,
				by: 'user' as const,
				way: way.kind
			})),
		...(user.email_verified
			? [
					{
						id: 'e-confirm',
						kind: 'address_confirmed' as const,
						at: between(0.005),
						by: 'user' as const
					}
				]
			: [])
	].sort((a, b) => b.at.localeCompare(a.at));
	return {
		...accountView(db, project, user),
		ways_in: ways,
		factors: stepped
			? [
					{
						id: `${user.id}-totp`,
						kind: 'totp',
						name: 'iPhone',
						set_by: 'user',
						created_at: between(0.6),
						last_used_at: user.last_seen_at,
						codes_left: null,
						before_proof: false
					},
					{
						id: `${user.id}-codes`,
						kind: 'recovery_code',
						name: null,
						set_by: 'user',
						created_at: between(0.65),
						last_used_at: null,
						codes_left: 8,
						before_proof: false
					}
				]
			: [],
		recoverable: user.email_verified || user.methods.includes('google'),
		sessions,
		events,
		attributes: valuesOf(db, project, state, user),
		user_metadata: user.name ? { full_name: user.name } : {},
		app_metadata: { provider: user.methods[0] ?? 'anonymous', providers: user.methods },
		person: person ? { id: person.id, accounts: person.accounts.length, second_step: false } : null
	};
}

function personView(db: MockDb, workspaceId: string, person: MockPerson): Person {
	const ban = personBanOf(db, workspaceId, person);
	const used = [...person.accounts].sort((a, b) =>
		(b.user.last_seen_at ?? '').localeCompare(a.user.last_seen_at ?? '')
	);
	return {
		id: person.id,
		email: person.email,
		email_verified: true,
		name: person.name,
		picture_url: null,
		status: ban ? 'banned' : 'active',
		ban,
		methods: [...new Set(person.accounts.flatMap(({ user }) => user.methods))],
		projects: person.accounts.length,
		used_projects: used.map(({ project }) => ({ id: project.id, name: project.name })),
		created_at: person.created_at,
		last_seen_at: person.last_seen_at
	};
}

/** The shared attributes of a person: the workspace's definitions, stored once for all accounts. */
function sharedValuesOf(db: MockDb, workspaceId: string, person: MockPerson) {
	const first = person.accounts[0];
	const stored = first ? (pillarsOf(db, first.project).values?.[first.user.id] ?? {}) : {};
	return Object.fromEntries(
		workspaceAuthOf(db, workspaceId).attributes.map((a) => [a.name, stored[a.name] ?? a.default])
	);
}

function personDetailView(db: MockDb, workspaceId: string, person: MockPerson): PersonDetail {
	const view = personView(db, workspaceId, person);
	const auth = workspaceAuthOf(db, workspaceId);
	const recent = Boolean(
		person.last_seen_at && Date.now() - Date.parse(person.last_seen_at) < 14 * DAY
	);
	const signedOut = auth.person_signed_out?.includes(person.id) || view.status === 'banned';
	return {
		...view,
		accounts: [...person.accounts]
			.sort((a, b) => (b.user.last_seen_at ?? '').localeCompare(a.user.last_seen_at ?? ''))
			.map(({ project, user }) => ({
				...accountView(db, project, user),
				project: { id: project.id, name: project.name }
			})),
		factors: [],
		recoverable: true,
		ways_in: view.methods.map((kind): WayIn => ({
			id: `${person.id}-${kind}`,
			kind,
			detail: kind === 'google' ? person.email : null,
			set_by: kind === 'email_code' ? null : 'user',
			created_at: person.created_at,
			last_used_at: person.last_seen_at
		})),
		sessions:
			recent && !signedOut
				? [
						{
							id: `${person.id}-sso`,
							browser: 'Chrome',
							os: 'macOS',
							created_at: person.created_at,
							last_active_at: person.last_seen_at ?? person.created_at
						}
					]
				: [],
		events: [],
		attributes: sharedValuesOf(db, workspaceId, person)
	};
}

function workspacePerson(ctx: Ctx, min: 'developer' | 'admin') {
	const ws = workspaceById(ctx, ctx.params.workspace ?? '');
	requireRole(ctx, ws.id, min);
	authOn(ctx, ws.id);
	const person = peopleOf(ctx.db, ws.id).find((p) => p.id === ctx.params.user);
	if (!person) return fail(404, 'not_found');
	return { ws, person };
}

/** An account of the project in the path: what a project's page does stays in that project. */
function projectAccount(ctx: Ctx, min: 'developer' | 'admin' = 'admin') {
	const { project, state } = projectState(ctx, min);
	authOn(ctx, project.workspace_id);
	const user = state.users.find((u) => u.id === ctx.params.user);
	if (!user) return fail(404, 'not_found');
	return { project, state, user };
}

/** A ban as sent: a reason, and an end in the future or none. */
function banBody(ctx: Ctx): { reason: string; until: string | null } {
	const reason = str(ctx.body, 'reason').trim();
	const until = (ctx.body as { until?: unknown }).until ?? null;
	validate([
		['reason', reason.length > 0, 'required'],
		['reason', reason.length <= 200, 'too_long'],
		[
			'until',
			until === null || (typeof until === 'string' && Date.parse(until) > Date.now()),
			'invalid_format'
		]
	]);
	return { reason, until: until as string | null };
}

const matches = (search: string, email: string | null, name: string | null) =>
	!search ||
	(email ?? '').startsWith(search) ||
	(name ?? '').toLowerCase().startsWith(search) ||
	(name ?? '').toLowerCase().includes(` ${search}`);

/** `total` on the first page only, counted up to 10 001 ("more than 10 000"). */
const firstPageTotal = (ctx: Ctx, count: number) =>
	ctx.url.searchParams.get('cursor') ? {} : { total: Math.min(count, 10_001) };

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
	owner: Pick<Attribute, 'scope' | 'project_id'>,
	workspaceId: string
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
	const writers = writersOf(ctx, owner.scope, workspaceId, owner.scope === 'workspace' ? [] : null);
	return {
		id: uuid(),
		name,
		type,
		...owner,
		writers,
		writable_by: ctx.body.writable_by === 'user' ? 'user' : 'backend',
		include_in_session: ctx.body.include_in_session === true,
		default: initial,
		validation: validation ?? {},
		created_at: now()
	};
}

/** The API's limit on a shared attribute's writers. */
const WRITERS_MAX = 500;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * A shared attribute's `writers` as the API checks them (auth.md, user attributes): a list of
 * distinct ids of the workspace's projects, at most 500; a project's own attribute has none.
 * `fallback` when the body leaves it out.
 */
function writersOf(
	ctx: Ctx,
	scope: Attribute['scope'],
	workspaceId: string | null,
	fallback: string[] | null
): string[] | null {
	const raw = ctx.body.writers;
	if (raw === undefined) return fallback;
	if (scope === 'project')
		return fail(422, 'validation_failed', [{ field: 'writers', code: 'not_allowed' }]);
	if (!Array.isArray(raw))
		return fail(422, 'validation_failed', [{ field: 'writers', code: 'invalid_type' }]);
	validate([
		['writers', raw.length <= WRITERS_MAX, 'too_many'],
		...raw.map((id, i): [string, boolean, string] => [
			`writers[${i}]`,
			typeof id === 'string' && UUID.test(id),
			'invalid_format'
		])
	]);
	const ids = raw as string[];
	validate([['writers', new Set(ids).size === ids.length, 'duplicate']]);
	const known = new Set(workspaceProjects(ctx.db, workspaceId ?? '').map((p) => p.id));
	validate([['writers', ids.every((id) => known.has(id)), 'unknown_project']]);
	return [...ids].sort();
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
			workspaceId,
			remove: () => (auth.attributes = auth.attributes.filter((a) => a.id !== id)),
			states: workspaceProjects(ctx.db, workspaceId).map((p) => pillarsOf(ctx.db, p))
		};
	}
	const { item, state } = owning(ctx, (s) => s.attributes, id, min);
	return {
		item,
		workspaceId: null,
		remove: () => (state.attributes = state.attributes.filter((a) => a.id !== id)),
		states: [state]
	};
}

/** The domain the mock's own mail comes from. */
const INSTANCE_MAIL_DOMAIN = 'mail.oxarium.example';

/**
 * What the mock's DNS says about the sender's domain (EM-02). The instance's own domain has both
 * records. A workspace's domain has its SPF, and its DMARC from the second look on, as if the
 * admin created it in between. Two first labels show the other answers: `two.` has two SPF
 * records, one of them with markup in it (it is the domain owner's text), `down.` cannot be
 * looked up.
 */
function senderDns(auth: MockWorkspaceAuth): SenderDns {
	const from = auth.sender?.from ?? null;
	const domain = from ? (/@([^>\s]+)/.exec(from)?.[1] ?? null) : INSTANCE_MAIL_DOMAIN;
	if (!domain) return { domain: null, spf: null, dmarc: null };
	const counts = (auth.sender_dns_looks ??= {});
	const looks = (counts[domain] = (counts[domain] ?? 0) + 1);
	const spf = `v=spf1 include:_spf.${domain} ~all`;
	const dmarc = `v=DMARC1; p=quarantine; rua=mailto:dmarc@${domain}`;
	const check = (
		name: string,
		status: SenderDnsCheck['status'],
		records: string[],
		policy: SenderDnsCheck['policy'] = null
	): SenderDnsCheck => ({ name, status, records, policy });
	if (domain.startsWith('down.'))
		return {
			domain,
			spf: check(domain, 'unknown', []),
			dmarc: check(`_dmarc.${domain}`, 'unknown', [])
		};
	if (domain.startsWith('two.'))
		return {
			domain,
			spf: check(domain, 'invalid', [spf, 'v=spf1 <img src=x onerror="document.title=1"> -all']),
			dmarc: check(`_dmarc.${domain}`, 'ok', [dmarc], 'quarantine')
		};
	const found = from === null || looks > 1;
	return {
		domain,
		spf: check(domain, 'ok', [spf]),
		dmarc: found
			? check(`_dmarc.${domain}`, 'ok', [dmarc], 'quarantine')
			: check(`_dmarc.${domain}`, 'missing', [])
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
		'GET',
		'/v1/workspaces/:workspace/auth/sender/dns',
		(ctx) => {
			const ws = workspaceById(ctx, ctx.params.workspace ?? '');
			requireRole(ctx, ws.id, 'admin');
			return json(200, senderDns(workspaceAuthOf(ctx.db, ws.id)));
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
			// The whole document, as the server takes it: a field left out returns to its default
			// (off, open sign-up, email code only, no client, the instance's sender); only the
			// write-only secrets are kept.
			const methods: MockWorkspaceAuth['methods'] = {
				google: false,
				email_code: true,
				password: false,
				// Kept when left out: a client that does not know it takes no way in away.
				...(auth.methods.passkey === undefined ? {} : { passkey: auth.methods.passkey })
			};
			if (body.methods && typeof body.methods === 'object') {
				const sent = body.methods as Record<string, unknown>;
				if (typeof sent.passkey === 'boolean') methods.passkey = sent.passkey;
				methods.google = sent.google === true;
				methods.email_code = sent.email_code !== false;
				methods.password = sent.password === true;
			}
			const google = {
				client_id: null as string | null,
				has_client_secret: auth.google.has_client_secret
			};
			if (body.google && typeof body.google === 'object') {
				const sent = body.google as Record<string, unknown>;
				if (typeof sent.client_id === 'string') google.client_id = sent.client_id.trim() || null;
				if (typeof sent.client_secret === 'string' && sent.client_secret)
					google.has_client_secret = true;
			}
			let sender: MockWorkspaceAuth['sender'] = null;
			if (body.sender === null || body.sender === undefined) sender = null;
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
			// The providers: the list sent is the whole list (one left out is removed), secrets are
			// kept when left out, and Google's entry is `methods.google` and `google` (both sent
			// with different values: 422). No list: the stored ones stay, as on the server.
			let providers = auth.providers ?? {};
			let apps = auth.apps ?? {};
			if (Array.isArray(body.providers)) {
				const list = body.providers as Record<string, unknown>[];
				validate([['providers', list.length <= 20, 'too_long']]);
				providers = {};
				apps = {};
				const text = (value: unknown) =>
					typeof value === 'string' && value.trim() ? value.trim() : null;
				const words = (value: unknown, max: number) =>
					value === undefined ||
					(Array.isArray(value) &&
						value.length <= max &&
						value.every((w) => typeof w === 'string' && /^\S{1,200}$/.test(w)));
				for (const entry of list) {
					const key = typeof entry.key === 'string' ? entry.key : '';
					validate([['key', PROVIDER_KEY.test(key) && !(key in providers), 'invalid_format']]);
					const before: MockProvider | undefined =
						key === 'google'
							? { enabled: auth.methods.google, ...auth.google }
							: auth.providers?.[key];
					const next: MockProvider = {
						enabled: entry.enabled === true,
						client_id: text(entry.client_id),
						has_client_secret:
							Boolean(text(entry.client_secret)) || (before?.has_client_secret ?? false)
					};
					const oidc = key.startsWith('custom-') ? entry.kind === 'oidc' : OIDC_PRESETS.has(key);
					if (key === 'apple') {
						const apple = (entry.apple ?? {}) as Record<string, unknown>;
						next.team_id = text(apple.team_id);
						next.key_id = text(apple.key_id);
						next.has_private_key =
							Boolean(text(apple.private_key)) || (before?.has_private_key ?? false);
					}
					if (key === 'microsoft')
						next.tenant =
							text((entry.microsoft as Record<string, unknown> | undefined)?.tenant) ?? 'common';
					if (key.startsWith('custom-')) {
						const issuer = text(entry.issuer);
						validate([
							[
								'name',
								Boolean(text(entry.name)) && String(entry.name).length <= 60,
								'invalid_format'
							],
							['kind', entry.kind === 'oidc' || entry.kind === 'oauth2', 'invalid_format'],
							[
								'issuer',
								entry.kind !== 'oidc' || /^https:\/\/\S+$/.test(issuer ?? ''),
								'invalid_format'
							]
						]);
						next.custom = {
							name: String(entry.name).trim(),
							kind: entry.kind,
							issuer,
							authorization_endpoint: text(entry.authorization_endpoint),
							token_endpoint: text(entry.token_endpoint),
							userinfo_endpoint: text(entry.userinfo_endpoint),
							scopes: Array.isArray(entry.scopes) ? entry.scopes : [],
							claims: entry.claims ?? {},
							email_trust: entry.email_trust ?? 'never'
						};
					}
					validate([
						['client_id', !next.enabled || Boolean(next.client_id), 'required'],
						key === 'apple'
							? [
									'apple',
									!next.enabled || Boolean(next.team_id && next.key_id && next.has_private_key),
									'required'
								]
							: ['client_secret', !next.enabled || next.has_client_secret, 'required'],
						['extra_client_ids', words(entry.extra_client_ids, 10), 'invalid_format'],
						[
							'extra_client_ids',
							oidc || !(entry.extra_client_ids as unknown[] | undefined)?.length,
							'not_allowed'
						],
						['app_scopes', words(entry.app_scopes, 20), 'invalid_format']
					]);
					// What apps may do: left out is the default.
					apps[key] = {
						extra_client_ids: (entry.extra_client_ids as string[] | undefined) ?? [],
						id_token_without_nonce: oidc && entry.id_token_without_nonce === true,
						app_scopes: (entry.app_scopes as string[] | undefined) ?? [],
						app_tokens: entry.app_tokens === true
					};
					if (key !== 'google') {
						providers[key] = next;
						continue;
					}
					const sentGoogle = (body.methods as Record<string, unknown> | undefined)?.google;
					const sentClient = (body.google as Record<string, unknown> | undefined)?.client_id;
					validate([
						[
							'providers',
							(sentGoogle === undefined || sentGoogle === next.enabled) &&
								(sentClient === undefined || (text(sentClient) ?? null) === next.client_id),
							'conflict'
						]
					]);
					methods.google = next.enabled;
					google.client_id = next.client_id;
					google.has_client_secret = next.has_client_secret;
				}
				// No Google entry in the list: Google is off, as any provider left out.
				if (!list.some((entry) => entry.key === 'google')) methods.google = false;
			}
			const enabled = body.enabled === true;
			validate([
				// People must keep at least one way in, and Google needs its client.
				[
					'methods',
					!enabled ||
						methods.google ||
						methods.email_code ||
						methods.password ||
						Object.values(providers).some((p) => p.enabled),
					'required'
				],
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
					dns_records: [{ type: 'CNAME', name: domain, value: `${ws.slug}.${hosts.auth}` }]
				};
			auth.enabled = enabled;
			auth.methods = methods;
			auth.google = google;
			auth.providers = providers;
			auth.apps = apps;
			auth.sender = sender;
			auth.signup = body.signup === 'invite_only' ? 'invite_only' : 'open';
			auth.notify_new_device = body.notify_new_device === true;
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
					[
						'disabled_methods',
						METHODS.some((key) => key !== 'passkey' && ws[key] && !off.includes(key)),
						'last_method'
					]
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
			const apiAuth = ctx.body.api_auth as Record<string, unknown> | undefined;
			let stopped = 0;
			if (apiAuth && typeof apiAuth === 'object') {
				const rule = apiAuth.signup;
				if (rule !== undefined) {
					validate([
						[
							'api_auth.signup',
							rule === null || rule === 'open' || rule === 'closed',
							'invalid_value'
						]
					]);
					state.auth.api_auth = {
						...state.auth.api_auth,
						signup: rule as ProjectApiAuth['signup']
					};
				}
				for (const key of [
					'confirm_email',
					'anonymous',
					'manual_linking',
					'secure_password_change'
				] as const) {
					if (!(key in apiAuth)) continue;
					validate([[`api_auth.${key}`, typeof apiAuth[key] === 'boolean', 'invalid_format']]);
					state.auth.api_auth = { ...state.auth.api_auth, [key]: apiAuth[key] as boolean };
				}
				const sent = apiAuth.passkeys as { enabled?: boolean; rp_id?: string } | undefined;
				if (sent) {
					const before = { enabled: false, rp_id: null, ...state.auth.passkeys };
					const rpId = sent.rp_id ?? before.rp_id;
					validate([
						['api_auth.passkeys.rp_id', !sent.enabled || rpId !== null, 'required'],
						[
							'api_auth.passkeys.rp_id',
							!sent.rp_id || productionHosts(state, project).includes(sent.rp_id),
							'not_a_hostname'
						]
					]);
					// Those of the domain before open nothing any more (the demo has a passkey on every
					// seventh account).
					if (before.rp_id && rpId !== before.rp_id)
						stopped = state.users.filter((_, index) => index % 7 === 3).length;
					state.auth.passkeys = { enabled: sent.enabled ?? before.enabled, rp_id: rpId };
				}
			}
			for (const key of ['redirect_uris', 'post_logout_redirect_uris'] as const) {
				const sent = ctx.body[key];
				if (!Array.isArray(sent)) continue;
				validate([[key, sent.length <= 20 && sent.every((u) => isUrl(u)), 'invalid_format']]);
				state.auth[key] = sent as string[];
			}
			const view = projectAuthView(ctx.db, project, state);
			if (stopped && view.api_auth.passkeys) view.api_auth.passkeys.stopped = stopped;
			return json(200, view);
		}
	],
	[
		'POST',
		'/v1/environments/:environment/auth/secret-key/rotate',
		(ctx) => {
			const { project } = environmentById(ctx, ctx.params.environment ?? '');
			requireRole(ctx, project.workspace_id, 'admin');
			// Its own code has one for its sandboxes too, without sign-in.
			if (computeOf(ctx.db, project).deploySettings?.sandboxes !== 'people_and_app')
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
			const list = state.users
				.map((u) => ({ user: u, view: accountView(ctx.db, project, u) }))
				.filter(
					({ user, view }) =>
						(!status || view.status === status) &&
						matches(search, view.email, view.name) &&
						(!filter ||
							wanted === null ||
							valueText(valuesOf(ctx.db, project, state, user)[filter.name]) === wanted)
				)
				.map(({ view }) => view);
			return json(200, { ...paginate(ctx, list), ...firstPageTotal(ctx, list.length) });
		}
	],
	[
		'POST',
		'/v1/projects/:project/users',
		(ctx) => {
			// Admins only, and people only: a token cannot add or invite.
			const { project, state } = projectState(ctx, 'admin');
			if (ctx.principal?.kind === 'token') fail(403, 'forbidden');
			authOn(ctx, project.workspace_id);
			const email = str(ctx.body, 'email').trim().toLowerCase();
			const invite = (ctx.body as { invite?: unknown }).invite;
			const password = (ctx.body as { password?: unknown }).password;
			validate([
				['email', EMAIL.test(email) && email.length <= 254, 'invalid_format'],
				['invite', typeof invite === 'boolean', 'required'],
				[
					'password',
					password === undefined || (invite === false && typeof password === 'string'),
					'invalid_format'
				],
				['password', typeof password !== 'string' || password.length >= 10, 'too_short'],
				['password', typeof password !== 'string' || password.length <= 128, 'too_long']
			]);
			const at = now();
			const existing = state.users.find((u) => !u.anonymous && u.email === email);
			if (existing) {
				// An account that is there and not confirmed gets an invitation (an older link ends).
				if (invite && !existing.email_verified) {
					existing.invited_at = at;
					return json(200, accountView(ctx.db, project, existing));
				}
				// Only this project's account is ever named.
				fail(409, 'email_taken');
			}
			const user: MockUser = {
				id: uuid(),
				email,
				// Added without a mail: the admin vouches for the address.
				email_verified: !invite,
				name: null,
				picture_url: null,
				status: 'active',
				banned_reason: null,
				methods: invite ? [] : typeof password === 'string' ? ['password'] : ['email_code'],
				projects: 1,
				joined_at: at,
				created_at: at,
				last_seen_at: null,
				invited_at: invite ? at : null
			};
			state.users.unshift(user);
			return json(201, accountView(ctx.db, project, user));
		}
	],
	[
		'GET',
		'/v1/projects/:project/users/:user',
		(ctx) => {
			const { project, state, user } = projectAccount(ctx, 'developer');
			return json(200, accountDetailView(ctx.db, project, state, user));
		}
	],
	[
		'POST',
		'/v1/projects/:project/users/:user/ban',
		(ctx) => {
			const { project, user } = projectAccount(ctx);
			const ban = banBody(ctx);
			user.status = 'banned';
			user.banned_reason = ban.reason;
			user.banned_until = ban.until;
			user.banned_at = now();
			return json(200, accountView(ctx.db, project, user));
		}
	],
	[
		'POST',
		'/v1/projects/:project/users/:user/unban',
		(ctx) => {
			const { project, user } = projectAccount(ctx);
			// The workspace's ban is the workspace's to lift.
			if (!projectBanOf(user) && accountView(ctx.db, project, user).ban?.everywhere)
				fail(409, 'conflict');
			user.status = 'active';
			user.banned_reason = null;
			user.banned_until = null;
			user.banned_at = null;
			return json(200, accountView(ctx.db, project, user));
		}
	],
	[
		'DELETE',
		'/v1/projects/:project/users/:user/sessions/:session',
		(ctx) => {
			const { state, user } = projectAccount(ctx);
			const ended = ((state.ended_sessions ??= {})[user.id] ??= []);
			ended.push(ctx.params.session ?? '');
			return empty();
		}
	],
	[
		'POST',
		'/v1/projects/:project/users/:user/sessions/revoke',
		(ctx) => {
			const { state, user } = projectAccount(ctx);
			state.signed_out = [...new Set([...(state.signed_out ?? []), user.id])];
			return empty();
		}
	],
	[
		'POST',
		'/v1/projects/:project/users/:user/second-step/reset',
		(ctx) => {
			const { state, user } = projectAccount(ctx);
			const index = state.users.findIndex((u) => u.id === user.id);
			if (index % 7 !== 3 || state.step_reset?.includes(user.id)) fail(409, 'conflict');
			state.step_reset = [...(state.step_reset ?? []), user.id];
			state.signed_out = [...new Set([...(state.signed_out ?? []), user.id])];
			if (ctx.body.keep_password !== true)
				user.methods = user.methods.filter((method) => method !== 'password');
			return json(200, {
				way_left: user.email_verified || user.methods.length > 0
			});
		}
	],
	[
		'POST',
		'/v1/projects/:project/users/:user/password-link',
		(ctx) => {
			const { user } = projectAccount(ctx);
			if (user.anonymous) fail(409, 'conflict');
			return empty();
		}
	],
	[
		'PATCH',
		'/v1/projects/:project/users/:user/attributes',
		(ctx) => {
			const { project, state, user } = projectAccount(ctx, 'developer');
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
			return json(200, accountDetailView(ctx.db, project, state, user));
		}
	],
	[
		'GET',
		'/v1/projects/:project/users/:user/export',
		(ctx) => {
			const { project, state, user } = projectAccount(ctx);
			const detail = accountDetailView(ctx.db, project, state, user);
			return json(200, {
				exported_at: now(),
				project: { id: project.id, name: project.name },
				account: detail
			});
		}
	],
	[
		'DELETE',
		'/v1/projects/:project/users/:user',
		(ctx) => {
			const { state, user } = projectAccount(ctx);
			if (str(ctx.body, 'confirm') !== (user.anonymous ? user.id : user.email))
				fail(422, 'confirmation_mismatch');
			state.users = state.users.filter((u) => u.id !== user.id);
			if (state.values) delete state.values[user.id];
			return empty();
		}
	],
	// The workspace's users are its people: one per confirmed address, over every project.
	[
		'GET',
		'/v1/workspaces/:workspace/users',
		(ctx) => {
			const ws = workspaceById(ctx, ctx.params.workspace ?? '');
			requireRole(ctx, ws.id, 'developer');
			authOn(ctx, ws.id);
			const search = (ctx.url.searchParams.get('search') ?? '').trim().toLowerCase();
			const status = ctx.url.searchParams.get('status');
			const list = peopleOf(ctx.db, ws.id)
				.map((p) => personView(ctx.db, ws.id, p))
				.filter((p) => (!status || p.status === status) && matches(search, p.email, p.name));
			return json(200, { ...paginate(ctx, list), ...firstPageTotal(ctx, list.length) });
		}
	],
	[
		'GET',
		'/v1/workspaces/:workspace/users/:user',
		(ctx) => {
			const { ws, person } = workspacePerson(ctx, 'developer');
			return json(200, personDetailView(ctx.db, ws.id, person));
		}
	],
	[
		'PATCH',
		'/v1/workspaces/:workspace/users/:user/attributes',
		(ctx) => {
			const { ws, person } = workspacePerson(ctx, 'developer');
			const known = workspaceAuthOf(ctx.db, ws.id).attributes;
			const changes = Object.entries(ctx.body) as [string, AttributeValue][];
			validate(
				changes.map(([key, value]) => {
					const target = known.find((a) => a.name === key);
					return [key, Boolean(target) && !valueProblem(target!, value), 'invalid_format'];
				})
			);
			// Shared: one value, read by every account of the person.
			for (const { project, user } of person.accounts) {
				const state = pillarsOf(ctx.db, project);
				const values = ((state.values ??= {})[user.id] ??= {});
				for (const [key, value] of changes) {
					if (value === null) delete values[key];
					else values[key] = value;
				}
			}
			return json(200, personDetailView(ctx.db, ws.id, person));
		}
	],
	[
		'POST',
		'/v1/workspaces/:workspace/users/:user/ban',
		(ctx) => {
			const { ws, person } = workspacePerson(ctx, 'admin');
			const ban = banBody(ctx);
			const auth = workspaceAuthOf(ctx.db, ws.id);
			(auth.person_bans ??= {})[person.id] = { ...ban, at: now() };
			return json(200, personView(ctx.db, ws.id, person));
		}
	],
	[
		'POST',
		'/v1/workspaces/:workspace/users/:user/unban',
		(ctx) => {
			const { ws, person } = workspacePerson(ctx, 'admin');
			// Lifts the workspace's ban only: a project's own stays.
			delete workspaceAuthOf(ctx.db, ws.id).person_bans?.[person.id];
			return json(200, personView(ctx.db, ws.id, person));
		}
	],
	[
		'POST',
		'/v1/workspaces/:workspace/users/:user/sessions/revoke',
		(ctx) => {
			const { ws, person } = workspacePerson(ctx, 'admin');
			const auth = workspaceAuthOf(ctx.db, ws.id);
			auth.person_signed_out = [...new Set([...(auth.person_signed_out ?? []), person.id])];
			return empty();
		}
	],
	[
		'GET',
		'/v1/workspaces/:workspace/users/:user/export',
		(ctx) => {
			const { ws, person } = workspacePerson(ctx, 'admin');
			const detail = personDetailView(ctx.db, ws.id, person);
			return json(200, {
				exported_at: now(),
				person: detail,
				consents: detail.accounts.map((a) => ({
					project_id: a.project.id,
					granted_at: a.joined_at
				}))
			});
		}
	],
	[
		'DELETE',
		'/v1/workspaces/:workspace/users/:user',
		(ctx) => {
			const { ws, person } = workspacePerson(ctx, 'admin');
			if (str(ctx.body, 'confirm_email') !== person.email) fail(422, 'confirmation_mismatch');
			for (const { project, user } of person.accounts) {
				const state = pillarsOf(ctx.db, project);
				state.users = state.users.filter((u) => u.id !== user.id);
				if (state.values) delete state.values[user.id];
			}
			delete workspaceAuthOf(ctx.db, ws.id).person_bans?.[person.id];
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
			const created = newAttribute(ctx, taken, { scope: 'workspace', project_id: null }, ws.id);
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
			const created = newAttribute(
				ctx,
				attributesOf(ctx.db, project, state),
				{ scope: 'project', project_id: project.id },
				project.workspace_id
			);
			state.attributes.push(created);
			return json(201, created);
		}
	],
	[
		'PATCH',
		'/v1/attributes/:attribute',
		(ctx) => {
			const { item, workspaceId } = attributeById(ctx, 'developer');
			const body = ctx.body;
			const writers = writersOf(ctx, item.scope, workspaceId, item.writers ?? null);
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
			item.writers = writers;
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

	// ---------------------------------------------------------------- analytics
	[
		'GET',
		'/v1/projects/:project/analytics',
		(ctx) => {
			const { project, state } = projectState(ctx);
			const range = ctx.url.searchParams.get('range') ?? '7d';
			if (range !== '24h' && range !== '7d' && range !== '30d' && range !== '90d')
				return fail(422, 'validation_failed', [{ field: 'range', code: 'invalid_format' }]);
			const environments = ctx.db.environments.filter((e) => e.project_id === project.id);
			const asked = ctx.url.searchParams.get('environment_id');
			const environment = asked
				? environments.find((e) => e.id === asked)
				: environments.find((e) => e.kind === 'production');
			if (!environment) return fail(404, 'not_found');
			// Visitors come to production; a preview environment has its own, much smaller, count.
			const scoped =
				environment.kind === 'production'
					? state
					: { ...state, traffic: Math.round(state.traffic / 40), payments: [], users: [] };
			return json(
				200,
				analyticsView(
					scoped,
					{ project: project.id, environment: environment.id, slug: project.slug },
					range
				)
			);
		}
	],
	[
		'DELETE',
		'/v1/projects/:project/analytics',
		(ctx) => {
			const { project, state } = projectState(ctx, 'admin');
			if (str(ctx.body, 'confirm_name') !== project.name) return fail(422, 'confirmation_mismatch');
			state.analytics.erased_at = Date.now();
			return empty();
		}
	],
	[
		'GET',
		'/v1/projects/:project/analytics/settings',
		(ctx) => {
			const { project, state } = projectState(ctx);
			return json(200, analyticsSettings(project.id, state));
		}
	],
	[
		'PATCH',
		'/v1/projects/:project/analytics/settings',
		(ctx) => {
			const { project, state } = projectState(ctx, 'admin');
			const zone = ctx.body.time_zone;
			const paths = ctx.body.excluded_paths;
			validate([
				[
					'time_zone',
					zone === undefined || (typeof zone === 'string' && validZone(zone)),
					'invalid_format'
				],
				[
					'excluded_paths',
					paths === undefined ||
						(Array.isArray(paths) &&
							paths.length <= 20 &&
							paths.every((p) => typeof p === 'string' && p.startsWith('/') && p.length <= 200)),
					'invalid_format'
				]
			]);
			if (typeof ctx.body.enabled === 'boolean') state.analytics.enabled = ctx.body.enabled;
			if (typeof zone === 'string') state.analytics.time_zone = zone;
			if (Array.isArray(paths)) state.analytics.excluded_paths = paths as string[];
			return json(200, analyticsSettings(project.id, state));
		}
	]
];
