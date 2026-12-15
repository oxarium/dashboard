// Admin console, customers' workspaces and money (`/v1/admin/workspaces`,
// `/v1/admin/platform-payments`, `/v1/admin/platform-invoices`; admin.md). Operators only.
// A few customer workspaces are seeded the first time the console looks, each in another
// prepaid state, so every view has something to show.
import type { components } from '#lib/api/schema-draft.js';
import type { PlatformPlanName } from '#lib/features/platform/api.js';
import { computeRows, disabledAt, projectView } from './admin';
import { DAY, fail, json, paginate, requireOperator, type Ctx, type Handler } from './context';
import { uuid, type MockDb, type MockWorkspace } from './db';
import { planNameOf, plansOf, startPlan } from './platform';

type S = components['schemas'];
type Status = S['AdminWorkspaceStatus'];
type Payment = S['AdminPlatformPayment'];

type Money = {
	status: Status;
	period_end: string | null;
	pending_plan: PlatformPlanName | null;
	credit_idr: number;
};
type MoneyState = { workspaces: Record<string, Money>; payments: Payment[] };

const PAID: PlatformPlanName[] = ['pro', 'team', 'enterprise'];
const RENEWAL_DUE = 7 * DAY;
const DETAIL_MONEY = 10;

const iso = (offset: number) => new Date(Date.now() + offset).toISOString();

type Customer = {
	name: string;
	owner: [name: string, email: string];
	plan: PlatformPlanName;
	age: number;
	money: Money;
	payments: [kind: Payment['kind'], amount: number, status: Payment['status'], ago: number][];
	invoice?: { status: 'open' | 'paid'; total: number };
};

const CUSTOMERS: Customer[] = [
	{
		name: 'Warung Digital',
		owner: ['Ayu Kartika', 'ayu@warungdigital.id'],
		plan: 'pro',
		age: 62 * DAY,
		money: { status: 'active', period_end: iso(3 * DAY), pending_plan: null, credit_idr: 150_000 },
		payments: [
			['creation', 300_000, 'paid', 62 * DAY],
			['renewal', 300_000, 'paid', 32 * DAY],
			['credit', 150_000, 'paid', 12 * DAY],
			['renewal', 300_000, 'pending', 2 * DAY]
		],
		invoice: { status: 'paid', total: 412_500 }
	},
	{
		name: 'Toko Batik Nusantara',
		owner: ['Hendra Gunawan', 'hendra@tokobatik.id'],
		plan: 'team',
		age: 120 * DAY,
		money: { status: 'grace', period_end: iso(-1 * DAY), pending_plan: null, credit_idr: 0 },
		payments: [
			['renewal', 1_500_000, 'paid', 31 * DAY],
			['renewal', 1_500_000, 'pending', 1 * DAY]
		],
		invoice: { status: 'open', total: 1_725_000 }
	},
	{
		name: 'Klinik Sehat',
		owner: ['Maya Putri', 'maya@kliniksehat.id'],
		plan: 'pro',
		age: 95 * DAY,
		money: { status: 'suspended', period_end: iso(-5 * DAY), pending_plan: null, credit_idr: 0 },
		payments: [['renewal', 300_000, 'expired', 6 * DAY]]
	},
	{
		name: 'Bank Mitra',
		owner: ['Teguh Wibowo', 'teguh@bankmitra.co.id'],
		plan: 'enterprise',
		age: 200 * DAY,
		money: { status: 'active', period_end: null, pending_plan: null, credit_idr: 0 },
		payments: []
	},
	{
		name: 'Studio Lensa',
		owner: ['Rizky Ananda', 'rizky@studiolensa.id'],
		plan: 'free',
		age: 9 * DAY,
		money: { status: 'active', period_end: null, pending_plan: null, credit_idr: 0 },
		payments: []
	}
];

function seed(db: MockDb): MoneyState {
	const money: MoneyState = { workspaces: {}, payments: [] };
	const invoices = (plansOf(db), db.platform!.invoices);
	const payment = (
		ws: MockWorkspace,
		kind: Payment['kind'],
		amount: number,
		status: Payment['status'],
		ago: number
	) =>
		money.payments.push({
			id: uuid(Date.now() - ago),
			workspace: { id: ws.id, name: ws.name },
			kind,
			amount_idr: amount,
			status: status,
			duplicate: kind === 'credit',
			created_at: iso(-ago),
			paid_at: status === 'paid' ? iso(-ago + 10 * 60_000) : null,
			expires_at: iso(-ago + DAY)
		});
	for (const c of CUSTOMERS) {
		const created = Date.now() - c.age;
		const ws: MockWorkspace = {
			id: uuid(created),
			name: c.name,
			slug: c.name.toLowerCase().replaceAll(' ', '-'),
			created_at: new Date(created).toISOString()
		};
		db.workspaces.push(ws);
		const account = {
			id: uuid(created),
			email: c.owner[1],
			name: c.owner[0],
			password: 'password1234',
			created_at: ws.created_at,
			mfa_enabled: false,
			totp_secret: null,
			totp_pending: null,
			recovery_codes: []
		};
		db.accounts.push(account);
		db.memberships.push({
			workspace_id: ws.id,
			account_id: account.id,
			role: 'owner',
			joined_at: ws.created_at
		});
		startPlan(db, ws.id, c.plan);
		money.workspaces[ws.id] = c.money;
		for (const [kind, amount, status, ago] of c.payments) payment(ws, kind, amount, status, ago);
		if (c.invoice) {
			const month = new Date(Date.now() - 20 * DAY).toISOString().slice(0, 7);
			invoices.push({
				id: uuid(Date.now() - 14 * DAY),
				workspace_id: ws.id,
				number: `OXA-${month}-${String(invoices.length + 1).padStart(6, '0')}`,
				month,
				status: c.invoice.status,
				total_idr: c.invoice.total,
				lines: [],
				issued_at: iso(-14 * DAY),
				paid_at: c.invoice.status === 'paid' ? iso(-12 * DAY) : null,
				voided_at: null,
				void_reason: null
			});
		}
	}
	// Workspaces created on a paid plan and not paid yet (the cloud sign-up's).
	for (const [id, unpaid] of Object.entries(db.cloud?.unpaid ?? {})) {
		const ws = db.workspaces.find((w) => w.id === id);
		if (!ws) continue;
		money.workspaces[id] = {
			status: 'pending_payment',
			period_end: null,
			pending_plan: unpaid.plan,
			credit_idr: 0
		};
		payment(ws, 'creation', unpaid.checkout.amount_idr, 'pending', Date.now() - unpaid.created_at);
	}
	return money;
}

function state(db: MockDb): MoneyState {
	const holder = db as MockDb & { admin_money?: MoneyState };
	return (holder.admin_money ??= seed(db));
}

/** Seeds the customers once; every admin route calls it first. */
export function seedCustomers(db: MockDb): void {
	state(db);
}

/** A workspace that has had no money yet: active, no period. Acme's month runs to the 1st. */
function moneyOf(db: MockDb, ws: MockWorkspace): Money {
	const known = state(db).workspaces[ws.id];
	if (known) return known;
	const paid = PAID.includes(planNameOf(db, ws.id));
	const next = new Date();
	next.setUTCMonth(next.getUTCMonth() + 1, 1);
	return {
		status: 'active',
		period_end: paid ? next.toISOString() : null,
		pending_plan: null,
		credit_idr: 0
	};
}

function workspaceView(db: MockDb, ws: MockWorkspace): S['AdminWorkspace'] {
	const members = db.memberships.filter((m) => m.workspace_id === ws.id);
	const owner = members
		.filter((m) => m.role === 'owner')
		.sort((a, b) => a.joined_at.localeCompare(b.joined_at))
		.map((m) => db.accounts.find((a) => a.id === m.account_id))
		.find(Boolean);
	const money = moneyOf(db, ws);
	return {
		id: ws.id,
		name: ws.name,
		slug: ws.slug,
		plan: planNameOf(db, ws.id),
		status: money.status,
		owner: owner ? { id: owner.id, email: owner.email, name: owner.name } : null,
		members: members.length,
		projects: db.projects.filter((p) => p.workspace_id === ws.id).length,
		period_end: money.period_end,
		pending_plan: money.pending_plan,
		credit_idr: money.credit_idr,
		created_at: ws.created_at
	};
}

function oneOf<T extends string>(ctx: Ctx, name: string, allowed: readonly T[]): T | undefined {
	const value = ctx.url.searchParams.get(name);
	if (value === null) return undefined;
	if (!allowed.includes(value as T))
		fail(422, 'validation_failed', [{ field: name, code: 'invalid_value' }]);
	return value as T;
}

const on = (ctx: Ctx, name: string) => ctx.url.searchParams.get(name) === 'true';

function matches(ctx: Ctx, ...texts: string[]): boolean {
	const q = ctx.url.searchParams.get('q')?.trim().toLowerCase();
	return !q || texts.some((t) => t.toLowerCase().includes(q));
}

const PLANS = ['free', 'pro', 'team', 'enterprise', 'self_host'] as const;
const STATUSES = ['pending_payment', 'active', 'grace', 'suspended'] as const;

function renewalDue(w: S['AdminWorkspace']): boolean {
	if (w.status === 'grace') return true;
	return (
		w.status === 'active' &&
		w.period_end !== null &&
		Date.parse(w.period_end) <= Date.now() + RENEWAL_DUE
	);
}

function invoiceView(db: MockDb, invoice: S['PlatformInvoice']): S['AdminPlatformInvoice'] {
	const ws = db.workspaces.find((w) => w.id === invoice.workspace_id);
	return { ...invoice, workspace: { id: invoice.workspace_id, name: ws?.name ?? '' } };
}

const newest = <T extends { id: string }>(items: T[]) =>
	[...items].sort((a, b) => b.id.localeCompare(a.id));

export const adminMoneyRoutes: [method: string, pattern: string, handler: Handler][] = [
	[
		'GET',
		'/v1/admin/workspaces',
		(ctx) => {
			requireOperator(ctx);
			const plan = oneOf(ctx, 'plan', PLANS);
			const status = oneOf(ctx, 'status', STATUSES);
			const items = newest(ctx.db.workspaces)
				.map((w) => workspaceView(ctx.db, w))
				.filter((w) => matches(ctx, w.name, w.slug, w.owner?.email ?? ''))
				.filter((w) => !plan || w.plan === plan)
				.filter((w) => !status || w.status === status)
				.filter((w) => !on(ctx, 'paid') || PAID.includes(w.plan))
				.filter((w) => !on(ctx, 'renewal_due') || renewalDue(w))
				.filter((w) => !on(ctx, 'credit') || w.credit_idr > 0);
			return json(200, paginate(ctx, items));
		}
	],
	[
		'GET',
		'/v1/admin/workspaces/:workspace',
		(ctx) => {
			requireOperator(ctx);
			const ws = ctx.db.workspaces.find((w) => w.id === ctx.params.workspace);
			if (!ws) return fail(404, 'not_found');
			const db = ctx.db;
			return json(200, {
				...workspaceView(db, ws),
				members_list: db.memberships
					.filter((m) => m.workspace_id === ws.id)
					.flatMap((m) => {
						const a = db.accounts.find((x) => x.id === m.account_id);
						return a
							? [
									{
										account_id: a.id,
										email: a.email,
										name: a.name,
										role: m.role,
										disabled: disabledAt(db, a.id) !== null
									}
								]
							: [];
					}),
				projects_list: db.projects
					.filter((p) => p.workspace_id === ws.id)
					.map((p) => projectView(db, p)),
				invoices: newest((plansOf(db), db.platform!.invoices))
					.filter((i) => i.workspace_id === ws.id)
					.slice(0, DETAIL_MONEY),
				payments: newest(state(db).payments)
					.filter((p) => p.workspace.id === ws.id)
					.slice(0, DETAIL_MONEY),
				compute: computeRows(db, (row) => row.workspace.id === ws.id)
			} satisfies S['AdminWorkspaceDetail']);
		}
	],
	[
		'GET',
		'/v1/admin/platform-payments',
		(ctx) => {
			requireOperator(ctx);
			const status = oneOf(ctx, 'status', ['pending', 'paid', 'expired'] as const);
			const kind = oneOf(ctx, 'kind', ['creation', 'renewal', 'upgrade', 'credit'] as const);
			const workspace = ctx.url.searchParams.get('workspace_id');
			const items = newest(state(ctx.db).payments)
				.filter((p) => !status || p.status === status)
				.filter((p) => !kind || p.kind === kind)
				.filter((p) => !workspace || p.workspace.id === workspace);
			return json(200, paginate(ctx, items));
		}
	],
	[
		'GET',
		'/v1/admin/platform-invoices',
		(ctx) => {
			requireOperator(ctx);
			state(ctx.db);
			const workspace = ctx.url.searchParams.get('workspace_id');
			const items = newest(ctx.db.platform!.invoices)
				.map((i) => invoiceView(ctx.db, i))
				.filter((i) => matches(ctx, i.number, i.workspace.name))
				.filter((i) => !workspace || i.workspace_id === workspace);
			return json(200, paginate(ctx, items));
		}
	]
];
