/**
 * Billing of a project as the iteration 6 draft describes it: payment connections with
 * inheritance from the workspace, settings, products with price versions, payments with their
 * review and refund, subscriptions.
 */
import { sampleSlip } from './png';
import type {
	BillingSettings,
	BillingSummary,
	Connection,
	ConnectionList,
	Entitlement,
	Payment,
	PaymentDetail,
	PaymentMethod,
	PaymentMode,
	PaymentStatus,
	Product,
	Provider
} from '#lib/features/billing/api.js';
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
import { uuid, type MockDb, type MockProject } from './db';
import { pillarsOf, type MockPayment, type MockPillars } from './pillars';

const MIN = 60_000;
const DAY = 24 * 60 * MIN;
const NAME = /^[a-z][a-z0-9_]{0,39}$/;
const PROVIDERS: Provider[] = ['manual', 'midtrans', 'xendit', 'stripe'];
const METHODS: Record<Provider, PaymentMethod[]> = {
	manual: ['manual_transfer'],
	midtrans: ['qris', 'virtual_account', 'ewallet'],
	xendit: ['qris', 'virtual_account', 'ewallet'],
	stripe: ['card']
};
const CREDENTIALS: Record<Provider, string[]> = {
	manual: [],
	midtrans: ['server_key'],
	xendit: ['secret_key', 'callback_token'],
	stripe: ['api_key']
};

export function connection(
	scope: Connection['scope'],
	provider: Provider,
	mode: PaymentMode,
	extra: Partial<Connection> = {}
): Connection {
	const id = uuid();
	return {
		id,
		scope,
		provider,
		mode,
		methods: METHODS[provider],
		status: 'connected',
		status_message: null,
		bank: null,
		notification_url:
			provider === 'midtrans' || provider === 'xendit'
				? `https://acme.oxarium.app/webhooks/${id}`
				: null,
		has_credentials: provider !== 'manual',
		updated_at: now(),
		...extra
	};
}

const workspaceConnections = (db: MockDb, workspaceId: string): Connection[] =>
	((db.workspace_connections ??= {})[workspaceId] ??= []);

/** A project with a connection of its own uses only its own; otherwise the workspace's apply. */
function applying(db: MockDb, project: MockProject, state: MockPillars): Connection[] {
	return state.connections.length > 0
		? state.connections
		: workspaceConnections(db, project.workspace_id);
}

function inEffect(list: Connection[]): ConnectionList['in_effect'] {
	const rows: ConnectionList['in_effect'] = [];
	for (const mode of ['live', 'test'] as const) {
		for (const item of list) {
			if (item.mode !== mode || item.status === 'disabled') continue;
			for (const method of item.methods) {
				if (rows.some((row) => row.mode === mode && row.method === method)) continue;
				rows.push({
					mode,
					method,
					connection_id: item.id,
					provider: item.provider,
					scope: item.scope
				});
			}
		}
	}
	return rows;
}

/** PUT …/billing/connections/{provider}/{mode}, for a project's own list or the workspace's. */
function saveConnection(
	ctx: Ctx,
	scope: Connection['scope'],
	list: Connection[]
): { list: Connection[]; connection: Connection } {
	const provider = ctx.params.provider as Provider;
	const mode = ctx.params.mode as PaymentMode;
	if (!PROVIDERS.includes(provider) || !['test', 'live'].includes(mode)) fail(404, 'not_found');
	const existing = list.find((c) => c.provider === provider && c.mode === mode);
	const bank = (ctx.body.bank ?? {}) as Record<string, unknown>;
	const text = (value: unknown) => (typeof value === 'string' ? value.trim() : '');
	const sent = (ctx.body.credentials ?? {}) as Record<string, unknown>;
	const manual = provider === 'manual';
	validate([
		['bank.name', !manual || text(bank.name).length > 0, 'required'],
		['bank.account_number', !manual || text(bank.account_number).length > 0, 'required'],
		['bank.account_holder', !manual || text(bank.account_holder).length > 0, 'required'],
		...CREDENTIALS[provider].map((name): [string, boolean, string] => [
			`credentials.${name}`,
			text(sent[name]).length > 0 ||
				(existing?.has_credentials === true && sent[name] === undefined),
			'required'
		])
	]);
	// The provider is asked once before anything is stored; the demo refuses an obvious fake.
	if (Object.values(sent).some((value) => text(value).toLowerCase().includes('invalid')))
		fail(422, 'connection_check_failed');
	const methods = Array.isArray(ctx.body.methods)
		? METHODS[provider].filter((method) => (ctx.body.methods as unknown[]).includes(method))
		: (existing?.methods ?? METHODS[provider]);
	validate([['methods', methods.length > 0, 'required']]);
	const next = connection(scope, provider, mode, {
		...(existing ? { id: existing.id, notification_url: existing.notification_url } : {}),
		methods,
		status: ctx.body.enabled === false ? 'disabled' : 'connected',
		bank: manual
			? {
					name: text(bank.name),
					account_number: text(bank.account_number),
					account_holder: text(bank.account_holder)
				}
			: null
	});
	return {
		list: existing ? list.map((c) => (c === existing ? next : c)) : [...list, next],
		connection: next
	};
}

function withoutConnection(ctx: Ctx, list: Connection[]): Connection[] {
	const rest = list.filter(
		(c) => !(c.provider === ctx.params.provider && c.mode === ctx.params.mode)
	);
	if (rest.length === list.length) fail(404, 'not_found');
	return rest;
}

function userOf(state: MockPillars, id: string | undefined): string {
	if (!state.users.some((user) => user.id === id)) fail(404, 'not_found');
	return id ?? '';
}

/**
 * What a person has: a running subscription, a paid one-time product still inside its access
 * days, and what an admin granted. One line per name, the one that lasts longest; a revoke
 * hides the name until it is granted again.
 */
function entitlements(state: MockPillars, userId: string): Entitlement[] {
	const found: Entitlement[] = [];
	const productOf = (id: string) => state.products.find((product) => product.id === id);
	for (const subscription of state.subscriptions ?? []) {
		const name = productOf(subscription.product_id)?.entitlement;
		if (subscription.user_id !== userId || !name) continue;
		if (subscription.status === 'canceled' || subscription.status === 'expired') continue;
		found.push({
			entitlement: name,
			expires_at: subscription.current_period_end,
			source: 'subscription',
			source_id: subscription.id
		});
	}
	for (const payment of state.payments) {
		const product = productOf(payment.product_id);
		if (payment.user_id !== userId || payment.status !== 'paid' || !payment.paid_at) continue;
		if (product?.kind !== 'one_time' || !product.entitlement) continue;
		const until = product.access_days
			? new Date(Date.parse(payment.paid_at) + product.access_days * DAY).toISOString()
			: null;
		if (until && Date.parse(until) < Date.now()) continue;
		found.push({
			entitlement: product.entitlement,
			expires_at: until,
			source: 'payment',
			source_id: payment.id
		});
	}
	const own = state.access?.[userId];
	found.push(
		...(own?.granted ?? []).filter((g) => !g.expires_at || Date.parse(g.expires_at) > Date.now())
	);
	const lasting = (item: Entitlement) => (item.expires_at ? Date.parse(item.expires_at) : Infinity);
	const best = new Map<string, Entitlement>();
	for (const item of found) {
		if (own?.revoked.includes(item.entitlement) && item.source !== 'manual') continue;
		const current = best.get(item.entitlement);
		if (!current || lasting(item) > lasting(current)) best.set(item.entitlement, item);
	}
	return [...best.values()].sort((a, b) => a.entitlement.localeCompare(b.entitlement));
}

function project(ctx: Ctx, min: 'viewer' | 'developer' | 'admin' = 'viewer') {
	const found = projectById(ctx, ctx.params.project ?? '');
	requireRole(ctx, found.workspace_id, min);
	return { project: found, state: pillarsOf(ctx.db, found) };
}

/** The environment a list or summary is about: the one asked for, else production. */
function environmentOf(ctx: Ctx, found: MockProject) {
	const asked = ctx.url.searchParams.get('environment_id');
	const env = asked
		? environmentById(ctx, asked).env
		: ctx.db.environments.find((e) => e.project_id === found.id && e.kind === 'production');
	if (!env || env.project_id !== found.id) return fail(404, 'not_found');
	return env;
}

const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);
const publicPayment = ({
	review: _review,
	refund_reason: _reason,
	...payment
}: MockPayment): Payment => payment;

function summary(ctx: Ctx, found: MockProject, state: MockPillars): BillingSummary {
	const env = environmentOf(ctx, found);
	const mode: PaymentMode = env.kind === 'production' ? 'live' : 'test';
	const payments = state.payments.filter((p) => p.environment_id === env.id);
	const daily = Array.from({ length: 30 }, () => 0);
	const startToday = new Date().setHours(0, 0, 0, 0);
	for (const payment of payments) {
		if (!payment.paid_at || !['paid', 'partially_refunded'].includes(payment.status)) continue;
		const days = Math.floor((startToday + DAY - Date.parse(payment.paid_at)) / DAY);
		if (days >= 0 && days < 30) daily[29 - days] += payment.amount - payment.refunded_amount;
	}
	const recent = (status: PaymentStatus) =>
		payments.filter((p) => p.status === status && Date.now() - Date.parse(p.created_at) < 30 * DAY)
			.length;
	const last30 = sum(daily);
	const used = new Set(
		inEffect(applying(ctx.db, found, state))
			.filter((row) => row.mode === mode)
			.map((row) => row.connection_id)
	);
	return {
		project_id: found.id,
		environment_id: env.id,
		currency: state.billing.currency,
		mode,
		connections: applying(ctx.db, found, state).filter((item) => used.has(item.id)),
		// The sample only spans 30 days: give the comparison a plausible earlier period.
		revenue: {
			today: daily[29] ?? 0,
			last_30d: last30,
			previous_30d: Math.round(last30 * (0.8 + (state.seed % 7) * 0.02))
		},
		payments: {
			paid_30d: recent('paid'),
			pending: payments.filter((p) => p.status === 'pending').length,
			failed_30d: recent('failed') + recent('expired')
		},
		awaiting_review: payments.filter((p) => p.status === 'awaiting_review').length,
		active_subscriptions: (state.subscriptions ?? []).filter(
			(sub) => sub.environment_id === env.id && (sub.status === 'active' || sub.status === 'ending')
		).length,
		daily,
		as_of: now()
	};
}

function settings(found: MockProject, state: MockPillars): BillingSettings {
	return {
		project_id: found.id,
		reference_prefix: state.reference_prefix,
		locked: state.payments.length > 0,
		...state.billing
	};
}

function payment(ctx: Ctx, min: 'developer' | 'admin') {
	const { project: found, state } = project(ctx, min);
	const item = state.payments.find((p) => p.id === ctx.params.payment);
	if (!item) return fail(404, 'not_found');
	return { item, state, project: found };
}

function detail(ctx: Ctx, item: MockPayment): PaymentDetail {
	const events: PaymentDetail['events'] = [
		{ at: item.created_at, source: 'checkout', status: 'pending', detail: null }
	];
	const after = (ms: number) => new Date(Date.parse(item.created_at) + ms).toISOString();
	if (item.method === 'manual_transfer' && item.has_proof)
		events.push({
			at: after(3 * MIN),
			source: 'checkout',
			status: 'awaiting_review',
			detail: null
		});
	if (item.review)
		events.push({
			at: item.review.at,
			source: 'review',
			status: item.review.decision === 'approve' ? 'paid' : 'failed',
			detail: item.review.note
		});
	else if (item.paid_at)
		events.push({ at: item.paid_at, source: 'notification', status: 'paid', detail: null });
	else if (item.status === 'failed')
		events.push({ at: after(2 * MIN), source: 'notification', status: 'failed', detail: null });
	else if (item.status === 'expired')
		events.push({ at: item.expires_at, source: 'reconciliation', status: 'expired', detail: null });
	if (item.refunded_amount > 0)
		events.push({
			at: item.refunded_at ?? now(),
			source: 'admin',
			status: item.status,
			detail: item.refund_reason ?? null
		});
	const open = item.status === 'pending' || item.status === 'awaiting_review';
	return {
		...publicPayment(item),
		metadata: {},
		checkout_url: open ? `https://acme.oxarium.app/pay/${item.reference.toLowerCase()}` : null,
		receipt_url: item.receipt_number
			? `https://acme.oxarium.app/receipts/${item.id.replaceAll('-', '')}`
			: null,
		review: item.review ?? null,
		events,
		deliveries: (ctx.db.webhooks?.[item.environment_id]?.deliveries ?? []).filter(
			(sent) => sent.subject === item.reference
		)
	};
}

/** The project's backend is told at every enabled endpoint that listens for the event. */
function announce(ctx: Ctx, item: MockPayment, event: string): void {
	const hooks = ctx.db.webhooks?.[item.environment_id];
	for (const endpoint of hooks?.endpoints ?? []) {
		if (!endpoint.enabled) continue;
		const at = now();
		hooks!.deliveries.unshift({
			id: uuid(),
			webhook_id: endpoint.id,
			event_id: `evt_${uuid().slice(-10)}`,
			event,
			subject: item.reference,
			status: 'delivered',
			attempts: 1,
			response_status: 200,
			duration_ms: 120,
			error: null,
			created_at: at,
			last_attempt_at: at,
			next_attempt_at: null
		});
		endpoint.last_delivery = { status: 'delivered', at };
	}
}

function receiptNumber(state: MockPillars): string {
	const count = state.payments.filter((p) => p.receipt_number).length + 1;
	return `${state.reference_prefix}/${new Date().getFullYear()}/${String(count).padStart(5, '0')}`;
}

function productFields(body: Record<string, unknown>, kind: Product['kind'], current?: Product) {
	const amount = body.amount === undefined ? (current?.amount ?? null) : Number(body.amount);
	const topUp = (body.top_up ?? {}) as Record<string, unknown>;
	const number = (value: unknown, fallback: number | null) =>
		value === undefined ? fallback : value === null ? null : Number(value);
	const pack = current?.top_up ?? null;
	const top =
		kind === 'top_up'
			? {
					ledger: current?.top_up?.ledger ?? (typeof topUp.ledger === 'string' ? topUp.ledger : ''),
					credit: number(topUp.credit, pack?.credit ?? null),
					rate: number(topUp.rate, pack?.rate ?? null),
					min_amount: number(topUp.min_amount, pack?.min_amount ?? null),
					max_amount: number(topUp.max_amount, pack?.max_amount ?? null)
				}
			: null;
	const ranged = top !== null && top.rate !== null;
	const entitlement =
		body.entitlement === undefined
			? (current?.entitlement ?? null)
			: body.entitlement === null || body.entitlement === ''
				? null
				: typeof body.entitlement === 'string'
					? body.entitlement
					: '!';
	validate([
		[
			'amount',
			ranged
				? true
				: Number.isInteger(amount) &&
					(amount as number) >= 1 &&
					(amount as number) <= 999_999_999_999,
			'invalid_format'
		],
		['entitlement', entitlement === null || NAME.test(entitlement), 'invalid_format'],
		['top_up.ledger', top === null || top.ledger.length > 0, 'required'],
		[
			'top_up.credit',
			top === null || ranged || (Number.isInteger(top.credit) && (top.credit as number) >= 1),
			'required'
		],
		[
			'top_up.max_amount',
			!ranged ||
				(Number.isInteger(top.min_amount) &&
					Number.isInteger(top.max_amount) &&
					(top.min_amount as number) >= 1 &&
					(top.max_amount as number) >= (top.min_amount as number)),
			'invalid_format'
		]
	]);
	return {
		amount: ranged ? null : amount,
		interval:
			kind === 'subscription'
				? body.interval === 'year'
					? ('year' as const)
					: body.interval === 'month'
						? ('month' as const)
						: (current?.interval ?? ('month' as const))
				: null,
		entitlement: kind === 'top_up' ? null : entitlement,
		access_days:
			kind === 'one_time' ? number(body.access_days, current?.access_days ?? null) : null,
		grace_days:
			kind === 'subscription'
				? Math.min(7, Math.max(0, Number(body.grace_days ?? current?.grace_days ?? 0)))
				: 0,
		top_up: top
	};
}

export const billingRoutes: [method: string, pattern: string, handler: Handler][] = [
	[
		'GET',
		'/v1/projects/:project/billing',
		(ctx) => {
			const { project: found, state } = project(ctx);
			return json(200, summary(ctx, found, state));
		}
	],
	[
		'GET',
		'/v1/projects/:project/billing/settings',
		(ctx) => {
			const { project: found, state } = project(ctx);
			return json(200, settings(found, state));
		}
	],
	[
		'PATCH',
		'/v1/projects/:project/billing/settings',
		(ctx) => {
			const { project: found, state } = project(ctx, 'admin');
			const body = ctx.body;
			const text = (field: 'legal_name' | 'legal_address' | 'receipt_footer') =>
				body[field] === undefined
					? state.billing[field]
					: typeof body[field] === 'string' && body[field].trim()
						? body[field].trim()
						: null;
			const prefix = body.reference_prefix;
			const currency = body.currency;
			validate([
				[
					'reference_prefix',
					prefix === undefined || (typeof prefix === 'string' && /^[A-Z]{2,6}$/.test(prefix)),
					'invalid_format'
				],
				[
					'currency',
					currency === undefined || (typeof currency === 'string' && /^[A-Z]{3}$/.test(currency)),
					'invalid_format'
				],
				['legal_name', (text('legal_name')?.length ?? 0) <= 120, 'too_long'],
				['legal_address', (text('legal_address')?.length ?? 0) <= 300, 'too_long'],
				['receipt_footer', (text('receipt_footer')?.length ?? 0) <= 300, 'too_long']
			]);
			// Receipts already carry the prefix and the currency once there are payments.
			const fixed =
				state.payments.length > 0 &&
				((prefix !== undefined && prefix !== state.reference_prefix) ||
					(currency !== undefined && currency !== state.billing.currency));
			if (fixed) fail(409, 'conflict');
			if (typeof prefix === 'string') state.reference_prefix = prefix;
			if (typeof currency === 'string') state.billing.currency = currency;
			state.billing.legal_name = text('legal_name');
			state.billing.legal_address = text('legal_address');
			state.billing.receipt_footer = text('receipt_footer');
			if (typeof body.allow_test_in_production === 'boolean')
				state.billing.allow_test_in_production = body.allow_test_in_production;
			return json(200, settings(found, state));
		}
	],

	// ---------------------------------------------------------------- connections
	[
		'GET',
		'/v1/projects/:project/billing/connections',
		(ctx) => {
			const { project: found, state } = project(ctx);
			return json(200, {
				data: state.connections,
				in_effect: inEffect(applying(ctx.db, found, state))
			} satisfies ConnectionList);
		}
	],
	[
		'PUT',
		'/v1/projects/:project/billing/connections/:provider/:mode',
		(ctx) => {
			const { state } = project(ctx, 'admin');
			const saved = saveConnection(ctx, 'project', state.connections);
			state.connections = saved.list;
			return json(200, saved.connection);
		}
	],
	[
		'DELETE',
		'/v1/projects/:project/billing/connections/:provider/:mode',
		(ctx) => {
			const { state } = project(ctx, 'admin');
			state.connections = withoutConnection(ctx, state.connections);
			return empty();
		}
	],
	[
		'GET',
		'/v1/workspaces/:workspace/billing',
		(ctx) => {
			const ws = workspaceById(ctx, ctx.params.workspace);
			requireRole(ctx, ws.id, 'viewer');
			const rows = ctx.db.projects
				.filter((p) => p.workspace_id === ws.id)
				.map((found) => ({ found, state: pillarsOf(ctx.db, found) }))
				.filter(({ state }) => state.payments.length > 0 || state.products.length > 0)
				.map(({ found, state }) => {
					const numbers = summary(ctx, found, state);
					return {
						project_id: found.id,
						name: found.name,
						currency: numbers.currency,
						revenue: numbers.revenue,
						active_subscriptions: numbers.active_subscriptions,
						awaiting_review: numbers.awaiting_review
					};
				});
			const currencies = [...new Set(rows.map((row) => row.currency))];
			return json(200, {
				workspace_id: ws.id,
				by_currency: currencies.map((currency) => {
					const of = rows.filter((row) => row.currency === currency).map((row) => row.revenue);
					return {
						currency,
						revenue: {
							today: sum(of.map((r) => r.today)),
							last_30d: sum(of.map((r) => r.last_30d)),
							previous_30d: sum(of.map((r) => r.previous_30d))
						}
					};
				}),
				by_project: rows,
				awaiting_review: sum(rows.map((row) => row.awaiting_review)),
				as_of: now()
			});
		}
	],
	[
		'GET',
		'/v1/workspaces/:workspace/billing/connections',
		(ctx) => {
			const ws = workspaceById(ctx, ctx.params.workspace);
			requireRole(ctx, ws.id, 'viewer');
			const list = workspaceConnections(ctx.db, ws.id);
			return json(200, { data: list, in_effect: inEffect(list) });
		}
	],
	[
		'PUT',
		'/v1/workspaces/:workspace/billing/connections/:provider/:mode',
		(ctx) => {
			const ws = workspaceById(ctx, ctx.params.workspace);
			requireRole(ctx, ws.id, 'admin');
			const saved = saveConnection(ctx, 'workspace', workspaceConnections(ctx.db, ws.id));
			(ctx.db.workspace_connections ??= {})[ws.id] = saved.list;
			return json(200, saved.connection);
		}
	],
	[
		'DELETE',
		'/v1/workspaces/:workspace/billing/connections/:provider/:mode',
		(ctx) => {
			const ws = workspaceById(ctx, ctx.params.workspace);
			requireRole(ctx, ws.id, 'admin');
			(ctx.db.workspace_connections ??= {})[ws.id] = withoutConnection(
				ctx,
				workspaceConnections(ctx.db, ws.id)
			);
			return empty();
		}
	],

	// ---------------------------------------------------------------- entitlements
	[
		'GET',
		'/v1/projects/:project/users/:user/entitlements',
		(ctx) => {
			const { state } = project(ctx);
			return json(200, { data: entitlements(state, userOf(state, ctx.params.user)) });
		}
	],
	[
		'POST',
		'/v1/projects/:project/users/:user/entitlements',
		(ctx) => {
			const { state } = project(ctx, 'admin');
			const userId = userOf(state, ctx.params.user);
			const name = str(ctx.body, 'entitlement');
			const action = ctx.body.action;
			const expires = ctx.body.expires_at;
			const reason = str(ctx.body, 'reason').trim();
			validate([
				['entitlement', /^[a-z][a-z0-9_]{0,39}$/.test(name), 'invalid_format'],
				['action', action === 'grant' || action === 'revoke', 'required'],
				['reason', reason.length > 0, 'required'],
				[
					'expires_at',
					expires === undefined ||
						expires === null ||
						(typeof expires === 'string' && Date.parse(expires) > Date.now()),
					'invalid_format'
				]
			]);
			const access = (state.access ??= {});
			const own = (access[userId] ??= { granted: [], revoked: [] });
			own.granted = own.granted.filter((item) => item.entitlement !== name);
			own.revoked = own.revoked.filter((item) => item !== name);
			if (action === 'grant')
				own.granted.push({
					entitlement: name,
					expires_at: typeof expires === 'string' ? expires : null,
					source: 'manual',
					source_id: null
				});
			else own.revoked.push(name);
			return json(200, { data: entitlements(state, userId) });
		}
	],

	// ---------------------------------------------------------------- products
	[
		'GET',
		'/v1/projects/:project/products',
		(ctx) => json(200, { data: project(ctx).state.products })
	],
	[
		'POST',
		'/v1/projects/:project/products',
		(ctx) => {
			const { project: found, state } = project(ctx, 'developer');
			// Once customers pay for real, what they are charged is an admin's to change.
			if (state.payments.some((p) => p.mode === 'live'))
				requireRole(ctx, found.workspace_id, 'admin');
			const name = str(ctx.body, 'name').trim();
			const key = str(ctx.body, 'key');
			const kind = str(ctx.body, 'kind') as Product['kind'];
			validate([
				['key', NAME.test(key), 'invalid_format'],
				['name', name.length > 0, 'required'],
				['name', name.length <= 80, 'too_long'],
				['kind', ['one_time', 'subscription', 'top_up'].includes(kind), 'required'],
				['products', state.products.length < 100, 'too_many']
			]);
			if (state.products.some((p) => p.key === key))
				fail(409, 'name_taken', [{ field: 'key', code: 'taken' }]);
			const created: Product = {
				id: uuid(),
				project_id: found.id,
				key,
				name,
				description: str(ctx.body, 'description').trim() || null,
				kind,
				currency: state.billing.currency,
				...productFields(ctx.body, kind),
				active: true,
				price_version: 1,
				created_at: now(),
				updated_at: now()
			};
			state.products.unshift(created);
			return json(201, created);
		}
	],
	[
		'PATCH',
		'/v1/products/:product',
		(ctx) => {
			for (const [projectId, state] of Object.entries(ctx.db.pillars ?? {})) {
				const item = state.products.find((p) => p.id === ctx.params.product);
				if (!item) continue;
				const found = projectById(ctx, projectId);
				requireRole(
					ctx,
					found.workspace_id,
					state.payments.some((p) => p.mode === 'live') ? 'admin' : 'developer'
				);
				const name = ctx.body.name === undefined ? item.name : str(ctx.body, 'name').trim();
				validate([
					['name', name.length > 0, 'required'],
					['name', name.length <= 80, 'too_long']
				]);
				const next = productFields(ctx.body, item.kind, item);
				const repriced =
					next.amount !== item.amount ||
					next.interval !== item.interval ||
					next.top_up?.credit !== item.top_up?.credit ||
					next.top_up?.rate !== item.top_up?.rate;
				Object.assign(item, next, {
					name,
					description:
						ctx.body.description === undefined
							? item.description
							: str(ctx.body, 'description').trim() || null,
					active: typeof ctx.body.active === 'boolean' ? ctx.body.active : item.active,
					price_version: item.price_version + (repriced ? 1 : 0),
					updated_at: now()
				});
				return json(200, item);
			}
			return fail(404, 'not_found');
		}
	],
	[
		'DELETE',
		'/v1/products/:product',
		(ctx) => {
			for (const [projectId, state] of Object.entries(ctx.db.pillars ?? {})) {
				const item = state.products.find((p) => p.id === ctx.params.product);
				if (!item) continue;
				requireRole(ctx, projectById(ctx, projectId).workspace_id, 'admin');
				// Payments keep pointing at what was bought: such a product is archived instead.
				if (state.payments.some((p) => p.product_id === item.id)) item.active = false;
				else state.products = state.products.filter((p) => p !== item);
				return empty();
			}
			return fail(404, 'not_found');
		}
	],

	// ---------------------------------------------------------------- payments
	[
		'GET',
		'/v1/projects/:project/payments',
		(ctx) => {
			const { project: found, state } = project(ctx, 'developer');
			const env = environmentOf(ctx, found);
			const status = ctx.url.searchParams.get('status');
			const userId = ctx.url.searchParams.get('user_id');
			const search = (ctx.url.searchParams.get('search') ?? '').trim().toLowerCase();
			return json(
				200,
				paginate(
					ctx,
					state.payments
						.filter((p) => p.environment_id === env.id)
						.filter((p) => !status || p.status === status)
						.filter((p) => !userId || p.user_id === userId)
						.filter(
							(p) =>
								!search ||
								p.reference.toLowerCase().startsWith(search) ||
								(p.customer_email ?? '').toLowerCase().startsWith(search)
						)
						.map(publicPayment)
				)
			);
		}
	],
	[
		'GET',
		'/v1/projects/:project/payments/:payment',
		(ctx) => json(200, detail(ctx, payment(ctx, 'developer').item))
	],
	[
		'POST',
		'/v1/projects/:project/payments/:payment/review',
		(ctx) => {
			const { item, state } = payment(ctx, 'admin');
			if (item.status !== 'awaiting_review') fail(409, 'conflict');
			const approved = str(ctx.body, 'decision') === 'approve';
			const note = str(ctx.body, 'note').trim();
			validate([
				['decision', ['approve', 'reject'].includes(str(ctx.body, 'decision')), 'required'],
				['note', note.length <= 500, 'too_long']
			]);
			item.status = approved ? 'paid' : 'failed';
			item.paid_at = approved ? now() : null;
			if (approved) item.receipt_number = receiptNumber(state);
			item.review = {
				decision: approved ? 'approve' : 'reject',
				note: note || null,
				by: ctx.principal?.kind === 'account' ? ctx.principal.account.name : '',
				at: now()
			};
			announce(ctx, item, approved ? 'payment.paid' : 'payment.failed');
			return json(200, publicPayment(item));
		}
	],
	[
		'POST',
		'/v1/projects/:project/payments/:payment/mark-refunded',
		(ctx) => {
			const { item } = payment(ctx, 'admin');
			if (!['paid', 'partially_refunded'].includes(item.status)) fail(409, 'conflict');
			const amount = Number(ctx.body.amount);
			const reason = str(ctx.body, 'reason').trim();
			validate([
				[
					'amount',
					Number.isInteger(amount) && amount >= 1 && amount <= item.amount - item.refunded_amount,
					'invalid_format'
				],
				['reason', reason.length > 0, 'required'],
				['reason', reason.length <= 200, 'too_long']
			]);
			item.refunded_amount += amount;
			item.status = item.refunded_amount >= item.amount ? 'refunded' : 'partially_refunded';
			item.refund_reason = reason;
			item.refunded_at = now();
			announce(ctx, item, 'payment.refunded');
			return json(200, publicPayment(item));
		}
	],
	[
		'GET',
		'/v1/projects/:project/payments/:payment/proof',
		(ctx) => {
			const { item } = payment(ctx, 'admin');
			if (!item.has_proof) fail(404, 'not_found');
			return json(200, {
				url: `https://acme.oxarium.app/proofs/${item.id.replaceAll('-', '')}?expires=300`,
				content_type: 'image/jpeg',
				expires_at: new Date(Date.now() + 5 * MIN).toISOString()
			});
		}
	],
	[
		'GET',
		'/v1/projects/:project/payments/:payment/proof/file',
		(ctx) => {
			const { item } = payment(ctx, 'admin');
			if (!item.has_proof) fail(404, 'not_found');
			const slip = sampleSlip(Number.parseInt(item.id.replaceAll('-', '').slice(0, 8), 16));
			return new Response(slip.slice().buffer, {
				status: 200,
				headers: {
					'content-type': 'image/png',
					'content-length': String(slip.length),
					'cache-control': 'private, no-store',
					'x-content-type-options': 'nosniff'
				}
			});
		}
	],

	// ---------------------------------------------------------------- subscriptions
	[
		'GET',
		'/v1/projects/:project/subscriptions',
		(ctx) => {
			const { project: found, state } = project(ctx, 'developer');
			const env = environmentOf(ctx, found);
			const status = ctx.url.searchParams.get('status');
			const userId = ctx.url.searchParams.get('user_id');
			return json(
				200,
				paginate(
					ctx,
					(state.subscriptions ?? [])
						.filter((s) => s.environment_id === env.id)
						.filter((s) => !status || s.status === status)
						.filter((s) => !userId || s.user_id === userId)
				)
			);
		}
	],
	[
		'POST',
		'/v1/projects/:project/subscriptions/:subscription/cancel',
		(ctx) => {
			const { state } = project(ctx, 'admin');
			const item = (state.subscriptions ?? []).find((s) => s.id === ctx.params.subscription);
			if (!item) return fail(404, 'not_found');
			if (item.status === 'canceled' || item.status === 'expired') fail(409, 'conflict');
			item.status = 'canceled';
			item.canceled_at = now();
			return json(200, item);
		}
	]
];
