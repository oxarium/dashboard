/**
 * Platform billing as contract platform-billing.md describes it: the plan Oxarium bills a
 * workspace on, its usage per month and the platform's invoices. Usage is made up from what the
 * mock knows (services, databases, projects) and grows through the month, like the hourly
 * sample of the real server; prices are the contract's placeholders.
 */
import type {
	Currency,
	MeterUsage,
	PlatformCheckout,
	PlatformInvoice,
	PlatformInvoiceLine,
	PlatformMeter,
	PlatformPlan,
	PlatformPlanName,
	WorkspacePlan,
	WorkspaceUsage
} from '#lib/features/platform/api.js';
import {
	audit,
	fail,
	json,
	now,
	requireOperator,
	requireRole,
	str,
	validate,
	workspaceById,
	type Ctx,
	type Handler
} from './context';
import { uuid, type MockDb } from './db';
import { newCheckout } from './pay';

const GIB = 1024 ** 3;
const HOUR = 3_600_000;
const WIB = 7 * HOUR;

export type MockPlatform = {
	plans: PlatformPlan[];
	/** Plan periods by workspace id, oldest first; none means free. */
	periods: Record<string, { plan: PlatformPlanName; starts_at: string }[]>;
	invoices: PlatformInvoice[];
};

const PLANS: PlatformPlan[] = [
	{
		plan: 'free',
		tier: 'free',
		prices: { IDR: 0, USD: 0 },
		price_idr: 0,
		price_per: 'workspace',
		included: {},
		unit_prices: {},
		fee_rate: 0
	},
	{
		plan: 'pro',
		tier: 'paid',
		// Owner decision, 2026-12-15 (platform-billing.md "Currencies"): Rp60.000 or US$20.
		prices: { IDR: 60_000, USD: 2_000 },
		price_idr: 60_000,
		price_per: 'workspace',
		included: { compute: 750, database_compute: 750, database_storage: 300, egress: 100 },
		unit_prices: { compute: 250, database_compute: 300, database_storage: 50, egress: 1_500 },
		fee_rate: 0.007
	},
	{
		plan: 'team',
		tier: 'paid',
		prices: { IDR: 2_000_000, USD: 12_000 },
		price_idr: 2_000_000,
		price_per: 'workspace',
		included: { compute: 5_000, database_compute: 5_000, database_storage: 3_000, egress: 1_000 },
		unit_prices: { compute: 200, database_compute: 250, database_storage: 40, egress: 1_200 },
		fee_rate: 0.005
	},
	{
		plan: 'enterprise',
		tier: 'paid',
		prices: { IDR: 0, USD: 0 },
		price_idr: 0,
		price_per: 'workspace',
		included: {},
		unit_prices: {},
		fee_rate: 0
	}
];
const RANK: PlatformPlanName[] = ['free', 'pro', 'team', 'enterprise'];
// What an owner may choose. `team` is a hidden row now (platform-billing.md "Plans"): kept for
// workspaces already on it, never offered.
const OFFERED: PlatformPlanName[] = ['free', 'pro'];

const LIMITS: Record<'free' | 'paid', WorkspacePlan['limits']> = {
	// prd.md "Cloud plans": Free is the `nano` size for a database and a service alike; a service
	// sleeps after 1800 s idle, a database after 3600 s.
	free: {
		database: {
			cpu_millis: 500,
			memory_bytes: 512 * 1024 ** 2,
			quota_bytes: GIB,
			sleep_after_s: 3600,
			backup: 'daily'
		},
		compute: {
			max_cpu_millis: 500,
			max_memory_bytes: 512 * 1024 ** 2,
			max_replicas: 1,
			sleep_after_s: 1800,
			max_concurrent_requests: 200
		}
	},
	paid: {
		database: {
			cpu_millis: 1_000,
			memory_bytes: GIB,
			quota_bytes: 10 * GIB,
			sleep_after_s: null,
			backup: 'pitr'
		},
		compute: {
			max_cpu_millis: 4_000,
			max_memory_bytes: 8 * GIB,
			max_replicas: 10,
			sleep_after_s: null,
			max_concurrent_requests: null
		}
	}
};

function stateOf(db: MockDb): MockPlatform {
	return (db.platform ??= { plans: structuredClone(PLANS), periods: {}, invoices: [] });
}

/** The plans with their prices, as the operators last set them. */
export const plansOf = (db: MockDb): PlatformPlan[] => stateOf(db).plans;

/** What a workspace may be created on. */
export const offeredPlans = (db: MockDb): PlatformPlan[] =>
	plansOf(db).filter((p) => OFFERED.includes(p.plan));

/** A plan starts now for a workspace (its first payment was paid, or it is free). */
export function startPlan(db: MockDb, workspaceId: string, plan: PlatformPlanName): void {
	stateOf(db).periods[workspaceId] = [{ plan, starts_at: new Date().toISOString() }];
}

// ------------------------------------------------------------------ months (WIB)

/** `YYYY-MM` of an instant in WIB. */
export function monthOf(at: number): string {
	const wib = new Date(at + WIB);
	return `${wib.getUTCFullYear()}-${String(wib.getUTCMonth() + 1).padStart(2, '0')}`;
}

/** Midnight WIB of the month's first day, and of the next month's. */
function bounds(month: string): [start: number, end: number] {
	const [year, index] = month.split('-').map(Number) as [number, number];
	return [Date.UTC(year, index - 1, 1) - WIB, Date.UTC(year, index, 1) - WIB];
}

function planAt(state: MockPlatform, workspaceId: string, at: number): PlatformPlanName {
	let plan: PlatformPlanName = 'free';
	for (const period of state.periods[workspaceId] ?? []) {
		if (Date.parse(period.starts_at) <= at) plan = period.plan;
	}
	return plan;
}

/** The plan a workspace is on now. */
export const planNameOf = (db: MockDb, workspaceId: string): PlatformPlanName =>
	planAt(stateOf(db), workspaceId, Date.now());

const planRow = (state: MockPlatform, name: PlatformPlanName) =>
	state.plans.find((p) => p.plan === name)!;

/** The currency a workspace pays in (platform-billing.md "Currencies"); IDR where none was set. */
export const currencyOf = (db: MockDb, workspaceId: string): Currency =>
	db.workspaces.find((w) => w.id === workspaceId)?.currency ?? 'IDR';

/** A plan as a workspace sees it: with its price in the workspace's currency. */
const planIn = (plan: PlatformPlan, currency: Currency): PlatformPlan => ({
	...plan,
	price: plan.prices[currency],
	currency
});
const isPaid = (plan: PlatformPlan) => plan.prices.IDR > 0 || plan.prices.USD > 0;

/** The paid period `at` falls in: months counted from the day the plan was first paid. */
function periodOf(since: number, at: number): [start: number, end: number] {
	const from = new Date(since);
	const step = (n: number) =>
		Date.UTC(
			from.getUTCFullYear(),
			from.getUTCMonth() + n,
			from.getUTCDate(),
			from.getUTCHours(),
			from.getUTCMinutes()
		);
	let n = 0;
	while (step(n + 1) <= at) n++;
	return [step(n), step(n + 1)];
}

/** An upgrade was paid: the plan switches now, and the period's end stays. */
export function applyUpgrade(db: MockDb, workspaceId: string, plan: PlatformPlanName): void {
	const state = stateOf(db);
	const at = Date.now();
	const periods = (state.periods[workspaceId] ?? []).filter((p) => Date.parse(p.starts_at) <= at);
	periods.push({ plan, starts_at: new Date(at).toISOString() });
	state.periods[workspaceId] = periods;
}

function planView(ctx: Ctx, workspaceId: string): WorkspacePlan {
	const state = stateOf(ctx.db);
	const at = Date.now();
	const periods = state.periods[workspaceId] ?? [];
	const started = periods.filter((p) => Date.parse(p.starts_at) <= at);
	const next = periods.find((p) => Date.parse(p.starts_at) > at);
	const ws = ctx.db.workspaces.find((w) => w.id === workspaceId)!;
	// Every amount a workspace sees is in its currency; without the cloud there is none.
	const currency = ctx.db.cloud ? currencyOf(ctx.db, workspaceId) : null;
	const seen = (row: PlatformPlan) => (currency ? planIn(row, currency) : row);
	const plan = seen(planRow(state, planAt(state, workspaceId, at)));
	const choices = state.plans.filter((p) => OFFERED.includes(p.plan)).map(seen);
	const dueOf = (
		purpose: 'creation' | 'upgrade' | 'add_on',
		entry: { plan: PlatformPlanName; checkout: PlatformCheckout }
	) => ({
		purpose,
		// A larger compute size is no plan: its due names none.
		...(purpose === 'add_on' ? {} : { plan: entry.plan }),
		amount: entry.checkout.amount,
		currency: entry.checkout.currency,
		...(entry.checkout.currency === 'IDR' ? { amount_idr: entry.checkout.amount } : {}),
		checkout: entry.checkout
	});
	// Created on a paid plan and not paid yet: that plan, and its first period is due.
	const unpaid = ctx.db.cloud?.unpaid[workspaceId];
	if (unpaid) {
		return {
			workspace_id: workspaceId,
			enabled: true,
			status: 'pending_payment',
			currency,
			// As the server answers: the plan in force is still Free; `due.plan` is the one paid for.
			plan: seen(planRow(state, 'free')),
			since: ws.created_at,
			period_start: null,
			period_end: null,
			limits: LIMITS[planRow(state, 'free').tier],
			pending: null,
			due: dueOf('creation', unpaid),
			choices
		};
	}
	const since = started.at(-1)?.starts_at ?? ws.created_at;
	// Prepaid (cloud): a paid plan runs in periods of a month from the day it was paid.
	const period = ctx.db.cloud && isPaid(plan) ? periodOf(Date.parse(since), at) : null;
	const upgrade = ctx.db.cloud?.upgrades?.[workspaceId];
	const addOn = ctx.db.cloud?.addons?.[workspaceId];
	return {
		workspace_id: workspaceId,
		enabled: true,
		status: 'active',
		plan,
		since,
		...(ctx.db.cloud
			? {
					currency,
					period_start: period ? new Date(period[0]).toISOString() : null,
					period_end: period ? new Date(period[1]).toISOString() : null,
					credit: 0,
					...(currency === 'IDR' ? { credit_idr: 0 } : {}),
					due: upgrade ? dueOf('upgrade', upgrade) : addOn ? dueOf('add_on', addOn) : null
				}
			: {}),
		limits: LIMITS[plan.tier],
		pending: next ? { plan: next.plan, at: next.starts_at } : null,
		choices
	};
}

// ------------------------------------------------------------------ usage

const UNIT: Record<PlatformMeter, MeterUsage['unit']> = {
	compute: 'gib_hours',
	database_compute: 'gib_hours',
	database_storage: 'gib_days',
	egress: 'gib',
	analytics_events: 'events',
	build_minutes: 'minutes',
	projects: 'project_days',
	payment_volume: 'idr'
};
const METERS = Object.keys(UNIT) as PlatformMeter[];
const PER_PROJECT: PlatformMeter[] = ['compute', 'database_compute', 'database_storage', 'egress'];

/** A steady number from 0.5 to 1.5 per project, so each project uses its own amount. */
function weight(id: string): number {
	let hash = 0;
	for (const char of id) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
	return 0.5 + (hash % 1000) / 1000;
}

const round3 = (value: number) => Math.round(value * 1000) / 1000;
const rupiah = (value: number) => Math.round(value);

function usageOf(ctx: Ctx, workspaceId: string, month: string): WorkspaceUsage {
	const state = stateOf(ctx.db);
	const [start, end] = bounds(month);
	const at = Math.min(Date.now(), end);
	const hours = Math.max(0, (at - start) / HOUR);
	const days = hours / 24;
	const monthDays = (end - start) / (24 * HOUR);
	const projects = ctx.db.projects.filter((p) => p.workspace_id === workspaceId);
	const totals = Object.fromEntries(METERS.map((m) => [m, 0])) as Record<PlatformMeter, number>;
	const rows = projects.map((project) => {
		const w = weight(project.id);
		const services = ctx.db.compute?.[project.id]?.services.length ?? 0;
		const databases = ctx.db.databases.filter((d) => d.project_id === project.id).length;
		const quantities: Partial<Record<PlatformMeter, number>> = {
			compute: round3(Math.max(1, services) * 0.5 * w * hours),
			database_compute: round3(databases * 0.25 * w * hours * 0.6),
			database_storage: round3(databases * 1.4 * w * days),
			egress: round3(w * 4.2 * days)
		};
		for (const meter of PER_PROJECT) totals[meter] += quantities[meter] ?? 0;
		totals.projects += days;
		return { project_id: project.id, name: project.name, quantities };
	});
	totals.analytics_events = Math.round(projects.length * 3_800 * days);
	totals.build_minutes = Math.round(projects.length * 6 * days);
	totals.payment_volume = rupiah(projects.length * 1_250_000 * days);
	for (const meter of METERS) totals[meter] = round3(totals[meter]);

	const plan = planRow(state, planAt(state, workspaceId, at - 1));
	const lines: PlatformInvoiceLine[] = [];
	// Usage and monthly invoices stay in IDR (platform-billing.md "Currencies").
	if (plan.prices.IDR > 0) {
		const quantity = round3(plan.price_per === 'project' ? totals.projects : days);
		lines.push({
			kind: 'plan',
			plan: plan.plan,
			description:
				plan.price_per === 'project'
					? `${plan.plan} plan, ${quantity} project-days`
					: `${plan.plan} plan, ${quantity} days`,
			quantity,
			unit_price: plan.prices.IDR / monthDays,
			amount_idr: rupiah((plan.prices.IDR * quantity) / monthDays)
		});
	}
	const meters: MeterUsage[] = METERS.map((meter) => {
		const unitPrice = plan.unit_prices[meter] ?? null;
		const included = plan.included[meter] ?? 0;
		const billable = unitPrice === null ? 0 : round3(Math.max(0, totals[meter] - included));
		const charge = unitPrice === null ? 0 : rupiah(billable * unitPrice);
		if (charge > 0) {
			lines.push({
				kind: 'usage',
				meter,
				description: `${meter} above the included ${included}`,
				quantity: billable,
				unit_price: unitPrice,
				amount_idr: charge
			});
		}
		return {
			meter,
			unit: UNIT[meter],
			quantity: totals[meter],
			included,
			billable,
			unit_price: unitPrice,
			charge_idr: charge
		};
	});
	if (plan.fee_rate > 0 && totals.payment_volume > 0) {
		lines.push({
			kind: 'fee',
			description: `payment fee ${plan.fee_rate * 100} %`,
			quantity: totals.payment_volume,
			unit_price: plan.fee_rate,
			amount_idr: rupiah(totals.payment_volume * plan.fee_rate)
		});
	}
	return {
		workspace_id: workspaceId,
		month,
		estimate: Date.now() < end,
		as_of: hours > 0 ? new Date(Math.min(at, Date.now() - 20 * 60_000)).toISOString() : null,
		meters,
		projects: rows,
		lines,
		total_idr: lines.reduce((sum, line) => sum + (line.amount_idr ?? 0), 0)
	};
}

// ------------------------------------------------------------------ demo

/**
 * The demo workspace is on Pro since two months ago and has last month's invoice, paid.
 */
export function seedPlatformDemo(db: MockDb, workspaceId: string): void {
	const state = stateOf(db);
	const [thisMonth] = bounds(monthOf(Date.now()));
	const last = monthOf(thisMonth - 1);
	const [lastStart] = bounds(last);
	const before = monthOf(lastStart - 1);
	state.periods[workspaceId] = [
		{ plan: 'pro', starts_at: new Date(bounds(before)[0]).toISOString() }
	];
	const ctx = { db } as Ctx;
	const usage = usageOf(ctx, workspaceId, last);
	const issued = thisMonth + 5 * 60_000;
	state.invoices.push({
		id: uuid(),
		workspace_id: workspaceId,
		number: `OXA-${last}-000001`,
		month: last,
		status: 'paid',
		currency: 'IDR',
		total: usage.total_idr,
		total_idr: usage.total_idr,
		payment_id: null,
		seller: null,
		customer: null,
		lines: usage.lines,
		issued_at: new Date(issued).toISOString(),
		paid_at: new Date(issued + 2 * 24 * HOUR).toISOString(),
		voided_at: null,
		void_reason: null
	});
}

/**
 * A prepaid payment is in (platform-billing.md "Invoices"): its invoice, in the currency it was
 * paid in. The IDR copies are null on a USD invoice.
 */
export function recordPayment(
	db: MockDb,
	workspaceId: string,
	checkout: PlatformCheckout,
	plan: PlatformPlanName,
	at = Date.now()
): void {
	const state = stateOf(db);
	const kind =
		checkout.purpose === 'upgrade' || checkout.purpose === 'add_on' ? checkout.purpose : 'plan';
	const idr = checkout.currency === 'IDR' ? checkout.amount : null;
	const month = monthOf(at);
	state.invoices.push({
		id: uuid(),
		workspace_id: workspaceId,
		number: `OXA-${month}-${String(state.invoices.length + 1).padStart(6, '0')}`,
		month,
		status: 'paid',
		currency: checkout.currency,
		total: checkout.amount,
		total_idr: idr,
		payment_id: uuid(),
		seller: null,
		customer: null,
		lines: [
			{
				kind,
				plan,
				description: kind === 'add_on' ? 'Compute size, one month' : `${plan}, one month`,
				quantity: 1,
				unit_price: checkout.amount,
				amount: checkout.amount,
				amount_idr: idr
			}
		],
		issued_at: new Date(at).toISOString(),
		paid_at: new Date(at).toISOString(),
		voided_at: null,
		void_reason: null
	});
}

// ------------------------------------------------------------------ routes

const MONTH = /^(\d{4})-(0[1-9]|1[0-2])$/;

function setPlan(ctx: Ctx, workspaceId: string, plan: PlatformPlanName, at: number) {
	const state = stateOf(ctx.db);
	const periods = (state.periods[workspaceId] ?? []).filter((p) => Date.parse(p.starts_at) <= at);
	periods.push({ plan, starts_at: new Date(at).toISOString() });
	state.periods[workspaceId] = periods;
}

export const platformRoutes: [method: string, pattern: string, handler: Handler][] = [
	[
		'GET',
		'/v1/workspaces/:workspace/plan',
		(ctx) => {
			const ws = workspaceById(ctx, ctx.params.workspace);
			requireRole(ctx, ws.id, 'viewer');
			return json(200, planView(ctx, ws.id));
		}
	],
	[
		'POST',
		'/v1/workspaces/:workspace/plan',
		(ctx) => {
			const ws = workspaceById(ctx, ctx.params.workspace);
			requireRole(ctx, ws.id, 'owner');
			const wanted = str(ctx.body, 'plan') as PlatformPlanName;
			validate([['plan', OFFERED.includes(wanted), 'invalid']]);
			const state = stateOf(ctx.db);
			const at = Date.now();
			const current = planAt(state, ws.id, at);
			if (current === 'enterprise') fail(403, 'forbidden');
			// Drop a change still waiting; then start the new plan now or next month.
			state.periods[ws.id] = (state.periods[ws.id] ?? []).filter(
				(p) => Date.parse(p.starts_at) <= at
			);
			if (ctx.db.cloud?.upgrades) delete ctx.db.cloud.upgrades[ws.id];
			if (wanted === current) return json(200, planView(ctx, ws.id));
			const resource = { type: 'workspace', id: ws.id, name: ws.name };
			if (ctx.db.cloud && RANK.indexOf(wanted) > RANK.indexOf(current)) {
				// Prepaid: the difference for the rest of the period is paid first (a full first
				// period from Free); the plan switches when the checkout is paid.
				const view = planView(ctx, ws.id);
				const currency = currencyOf(ctx.db, ws.id);
				const price =
					planRow(state, wanted).prices[currency] - planRow(state, current).prices[currency];
				const [start, end] = [view.period_start, view.period_end].map((iso) =>
					iso ? Date.parse(iso) : null
				);
				// Every rounding rounds up to a whole minor unit.
				const amount =
					start && end ? Math.ceil((price * Math.max(end - at, 0)) / (end - start)) : price;
				(ctx.db.cloud.upgrades ??= {})[ws.id] = {
					plan: wanted,
					checkout: newCheckout('upgrade', wanted, Math.max(amount, 1), currency, at)
				};
				audit(ctx, ws.id, 'workspace.payment_due', resource, {
					metadata: { purpose: 'upgrade', plan: wanted }
				});
				return json(202, planView(ctx, ws.id));
			}
			if (RANK.indexOf(wanted) > RANK.indexOf(current)) {
				setPlan(ctx, ws.id, wanted, at);
				audit(ctx, ws.id, 'workspace.plan_changed', resource, {
					metadata: { from: current, to: wanted }
				});
			} else {
				// Downwards: at the end of what is paid for (prepaid), else at the next month.
				const paidUntil = planView(ctx, ws.id).period_end;
				const next = paidUntil ? Date.parse(paidUntil) : bounds(monthOf(at))[1];
				state.periods[ws.id].push({ plan: wanted, starts_at: new Date(next).toISOString() });
				audit(ctx, ws.id, 'workspace.plan_change_scheduled', resource, {
					metadata: { from: current, to: wanted, at: Math.floor(next / 1000) }
				});
			}
			return json(200, planView(ctx, ws.id));
		}
	],
	[
		'GET',
		'/v1/workspaces/:workspace/usage',
		(ctx) => {
			const ws = workspaceById(ctx, ctx.params.workspace);
			requireRole(ctx, ws.id, 'viewer');
			const month = ctx.url.searchParams.get('month') ?? monthOf(Date.now());
			validate([['month', MONTH.test(month) && month <= monthOf(Date.now()), 'invalid_format']]);
			return json(200, usageOf(ctx, ws.id, month));
		}
	],
	[
		'GET',
		'/v1/workspaces/:workspace/invoices',
		(ctx) => {
			const ws = workspaceById(ctx, ctx.params.workspace);
			requireRole(ctx, ws.id, 'admin');
			const data = stateOf(ctx.db)
				.invoices.filter((i) => i.workspace_id === ws.id)
				.sort((a, b) => b.month.localeCompare(a.month));
			return json(200, { data, next_cursor: null });
		}
	],
	[
		'GET',
		'/v1/platform-invoices/:invoice',
		(ctx) => {
			const invoice = stateOf(ctx.db).invoices.find((i) => i.id === ctx.params.invoice);
			if (!invoice) return fail(404, 'not_found');
			try {
				requireRole(ctx, invoice.workspace_id, 'admin');
			} catch {
				return fail(404, 'not_found');
			}
			return json(200, invoice);
		}
	],
	[
		'GET',
		'/v1/admin/plans',
		(ctx) => {
			requireOperator(ctx);
			return json(200, { data: stateOf(ctx.db).plans });
		}
	],
	[
		'PUT',
		'/v1/admin/plans/:plan',
		(ctx) => {
			requireOperator(ctx);
			const state = stateOf(ctx.db);
			const row = state.plans.find((p) => p.plan === ctx.params.plan);
			if (!row) return fail(404, 'not_found');
			const body = ctx.body as Partial<PlatformPlan>;
			const numbers = (value: unknown) =>
				typeof value === 'object' &&
				value !== null &&
				Object.entries(value).every(
					([key, n]) => METERS.includes(key as PlatformMeter) && typeof n === 'number' && n >= 0
				);
			validate([
				['prices', body.prices !== undefined || body.price_idr !== undefined, 'required'],
				[
					'prices',
					[body.prices?.IDR, body.prices?.USD, body.price_idr].every(
						(n) => n === undefined || (Number.isInteger(n) && n >= 0)
					),
					'invalid'
				],
				['price_per', body.price_per === 'workspace' || body.price_per === 'project', 'invalid'],
				['included', numbers(body.included), 'invalid'],
				['unit_prices', numbers(body.unit_prices), 'invalid'],
				[
					'fee_rate',
					typeof body.fee_rate === 'number' && body.fee_rate >= 0 && body.fee_rate < 0.1,
					'invalid'
				]
			]);
			// `prices` per currency; `price_idr` alone changes only IDR (the deprecated way).
			const prices = { ...row.prices, IDR: body.price_idr ?? row.prices.IDR, ...body.prices };
			Object.assign(row, {
				prices,
				price_idr: prices.IDR,
				price_per: body.price_per,
				included: body.included,
				unit_prices: body.unit_prices,
				fee_rate: body.fee_rate
			});
			audit(ctx, null, 'platform.plan_updated', { type: 'plan', id: row.plan, name: row.plan });
			return json(200, row);
		}
	],
	[
		'POST',
		'/v1/admin/workspaces/:workspace/plan',
		(ctx) => {
			requireOperator(ctx);
			const ws = ctx.db.workspaces.find((w) => w.id === ctx.params.workspace);
			if (!ws) return fail(404, 'not_found');
			const wanted = str(ctx.body, 'plan') as PlatformPlanName;
			validate([['plan', RANK.includes(wanted), 'invalid']]);
			const from = planAt(stateOf(ctx.db), ws.id, Date.now());
			setPlan(ctx, ws.id, wanted, Date.now());
			audit(
				ctx,
				ws.id,
				'workspace.plan_changed',
				{ type: 'workspace', id: ws.id, name: ws.name },
				{
					metadata: { from, to: wanted }
				}
			);
			return json(200, planView(ctx, ws.id));
		}
	],
	[
		'POST',
		'/v1/admin/platform-invoices/:invoice/void',
		(ctx) => {
			requireOperator(ctx);
			const invoice = stateOf(ctx.db).invoices.find((i) => i.id === ctx.params.invoice);
			if (!invoice) return fail(404, 'not_found');
			const reason = str(ctx.body, 'reason').trim();
			validate([['reason', reason.length > 0 && reason.length <= 500, 'required']]);
			if (invoice.status !== 'open') fail(409, 'conflict');
			Object.assign(invoice, { status: 'void', voided_at: now(), void_reason: reason });
			audit(ctx, invoice.workspace_id, 'platform.invoice_voided', {
				type: 'platform_invoice',
				id: invoice.id,
				name: invoice.number
			});
			return json(200, invoice);
		}
	]
];
