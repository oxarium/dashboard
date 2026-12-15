// Admin console, customers' workspaces and money (`/v1/admin/workspaces`,
// `/v1/admin/platform-payments`, `/v1/admin/platform-invoices`; admin.md). Operators only.
// A few customer workspaces are seeded the first time the console looks, each in another
// prepaid state and currency, so every view has something to show; manual transfers with a
// proof wait in the review queue.
import type { components } from '#lib/api/schema-draft.js';
import type { PlatformPlanName } from '#lib/features/platform/api.js';
import { computeRows, disabledAt, projectView } from './admin';
import {
	audit,
	DAY,
	fail,
	json,
	paginate,
	requireOperator,
	str,
	validate,
	type Ctx,
	type Handler
} from './context';
import { uuid, type MockDb, type MockWorkspace } from './db';
import { planNameOf, plansOf, startPlan } from './platform';
import { sampleSlip } from './png';

type S = components['schemas'];
type Status = S['AdminWorkspaceStatus'];
type Payment = S['AdminPlatformPayment'];
type Detail = S['AdminPlatformPaymentDetail'];
type Currency = 'IDR' | 'USD';

type Money = {
	status: Status;
	period_end: string | null;
	pending_plan: PlatformPlanName | null;
	/** Minor units of the workspace's currency. */
	credit: number;
};
type MoneyState = { workspaces: Record<string, Money>; payments: Detail[] };

/** The workspace's billing currency (platform-billing.md "Currencies"); IDR where none was set. */
const currencyOf = (ws: MockWorkspace): Currency =>
	(ws as MockWorkspace & { currency?: Currency }).currency ?? 'IDR';

const PAID: PlatformPlanName[] = ['pro', 'team', 'enterprise'];
const RENEWAL_DUE = 7 * DAY;
const DETAIL_MONEY = 10;

const iso = (offset: number) => new Date(Date.now() + offset).toISOString();

type Customer = {
	name: string;
	owner: [name: string, email: string];
	plan: PlatformPlanName;
	age: number;
	currency?: Currency;
	money: Money;
	/** `review`: a manual transfer with a proof, waiting for an operator. */
	payments: [
		kind: Payment['kind'],
		amount: number,
		status: Payment['status'] | 'review',
		ago: number
	][];
	invoice?: { status: 'open' | 'paid'; total: number };
};

const CUSTOMERS: Customer[] = [
	{
		name: 'Warung Digital',
		owner: ['Ayu Kartika', 'ayu@warungdigital.id'],
		plan: 'pro',
		age: 62 * DAY,
		money: { status: 'active', period_end: iso(3 * DAY), pending_plan: null, credit: 150_000 },
		payments: [
			['creation', 60_000, 'paid', 62 * DAY],
			['renewal', 60_000, 'paid', 32 * DAY],
			['credit', 150_000, 'paid', 12 * DAY],
			['renewal', 60_000, 'pending', 2 * DAY]
		],
		invoice: { status: 'paid', total: 412_500 }
	},
	{
		name: 'Toko Batik Nusantara',
		owner: ['Hendra Gunawan', 'hendra@tokobatik.id'],
		plan: 'team',
		age: 120 * DAY,
		money: { status: 'grace', period_end: iso(-1 * DAY), pending_plan: null, credit: 0 },
		payments: [
			['renewal', 1_500_000, 'paid', 31 * DAY],
			['renewal', 1_500_000, 'review', 3 * 3_600_000]
		],
		invoice: { status: 'open', total: 1_725_000 }
	},
	{
		name: 'Klinik Sehat',
		owner: ['Maya Putri', 'maya@kliniksehat.id'],
		plan: 'pro',
		age: 95 * DAY,
		money: { status: 'suspended', period_end: iso(-5 * DAY), pending_plan: null, credit: 0 },
		payments: [['renewal', 60_000, 'expired', 6 * DAY]]
	},
	{
		name: 'Nordlys Studio',
		owner: ['Ingrid Berg', 'ingrid@nordlys.studio'],
		plan: 'pro',
		currency: 'USD',
		age: 18 * DAY,
		money: { status: 'active', period_end: iso(12 * DAY), pending_plan: null, credit: 0 },
		payments: [
			['creation', 2_000, 'paid', 18 * DAY],
			['add_on', 1_000, 'review', 40 * 60_000]
		]
	},
	{
		name: 'Bank Mitra',
		owner: ['Teguh Wibowo', 'teguh@bankmitra.co.id'],
		plan: 'enterprise',
		age: 200 * DAY,
		money: { status: 'active', period_end: null, pending_plan: null, credit: 0 },
		payments: []
	},
	{
		name: 'Studio Lensa',
		owner: ['Rizky Ananda', 'rizky@studiolensa.id'],
		plan: 'free',
		age: 9 * DAY,
		money: { status: 'active', period_end: null, pending_plan: null, credit: 0 },
		payments: []
	}
];

/** The manual unique code added to a transfer: 1–999 rupiah, or 1–99 cents. */
function uniqueCode(id: string, currency: Currency): number {
	const n = Number.parseInt(id.replaceAll('-', '').slice(-6), 16);
	return (n % (currency === 'USD' ? 99 : 999)) + 1;
}

function seed(db: MockDb): MoneyState {
	const money: MoneyState = { workspaces: {}, payments: [] };
	const invoices = (plansOf(db), db.platform!.invoices);
	const payment = (
		ws: MockWorkspace,
		plan: PlatformPlanName | null,
		kind: Payment['kind'],
		amount: number,
		status: Payment['status'] | 'review',
		ago: number
	) => {
		const id = uuid(Date.now() - ago);
		const currency = currencyOf(ws);
		const owner = db.memberships.find((m) => m.workspace_id === ws.id && m.role === 'owner');
		money.payments.push({
			id,
			workspace: { id: ws.id, name: ws.name },
			kind,
			amount,
			currency,
			...(currency === 'IDR' ? { amount_idr: amount } : {}),
			status: status === 'review' ? 'pending' : status,
			review: status === 'review',
			duplicate: kind === 'credit' && status === 'paid',
			created_at: iso(-ago),
			paid_at: status === 'paid' ? iso(-ago + 10 * 60_000) : null,
			expires_at: iso(-ago + 3 * DAY),
			plan: kind === 'credit' ? null : plan,
			payer_email: db.accounts.find((a) => a.id === owner?.account_id)?.email ?? null,
			reference: `PAY-${id.replaceAll('-', '').slice(-8).toUpperCase()}`,
			transfer_amount: amount + uniqueCode(id, currency),
			proof: status === 'review' || status === 'paid'
		});
	};
	for (const c of CUSTOMERS) {
		const created = Date.now() - c.age;
		const ws: MockWorkspace = {
			id: uuid(created),
			name: c.name,
			slug: c.name.toLowerCase().replaceAll(' ', '-'),
			created_at: new Date(created).toISOString()
		};
		if (c.currency) Object.assign(ws, { currency: c.currency });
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
		for (const [kind, amount, status, ago] of c.payments)
			payment(ws, c.plan, kind, amount, status, ago);
		if (c.invoice) {
			const month = new Date(Date.now() - 20 * DAY).toISOString().slice(0, 7);
			invoices.push({
				id: uuid(Date.now() - 14 * DAY),
				workspace_id: ws.id,
				number: `OXA-${month}-${String(invoices.length + 1).padStart(6, '0')}`,
				month,
				status: c.invoice.status,
				currency: 'IDR',
				total: c.invoice.total,
				total_idr: c.invoice.total,
				payment_id: null,
				seller: null,
				customer: null,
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
			credit: 0
		};
		// The payer uploaded a proof: it waits for review.
		const checkout = unpaid.checkout as { amount?: number; amount_idr?: number };
		const amount = checkout.amount ?? checkout.amount_idr ?? 0;
		payment(ws, unpaid.plan, 'creation', amount, 'review', Date.now() - unpaid.created_at);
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
		credit: 0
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
		status: ws.status === 'pending_deletion' ? 'pending_deletion' : money.status,
		owner: owner ? { id: owner.id, email: owner.email, name: owner.name } : null,
		members: members.length,
		projects: db.projects.filter((p) => p.workspace_id === ws.id).length,
		period_end: money.period_end,
		pending_plan: money.pending_plan,
		purge_at: ws.purge_at ?? null,
		currency: currencyOf(ws),
		credit: money.credit,
		...(currencyOf(ws) === 'IDR' ? { credit_idr: money.credit } : {}),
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
const STATUSES = ['pending_payment', 'active', 'grace', 'suspended', 'pending_deletion'] as const;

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

/** A payment as lists show it (the detail's fields left out). */
function listed(p: Detail): Payment {
	const { plan, payer_email, reference, transfer_amount, proof, ...row } = p;
	void [plan, payer_email, reference, transfer_amount, proof];
	return row;
}

function paymentOf(ctx: Ctx): Detail {
	const found = state(ctx.db).payments.find((p) => p.id === ctx.params.payment);
	return found ?? fail(404, 'not_found');
}

/** Approving gives the workspace what it paid for; the mock's version of settling. */
function settle(db: MockDb, p: Detail): void {
	const ws = db.workspaces.find((w) => w.id === p.workspace.id);
	if (!ws) return;
	const money = moneyOf(db, ws);
	state(db).workspaces[ws.id] = money;
	if (p.kind === 'credit') {
		money.credit += p.amount;
		return;
	}
	if (money.pending_plan) {
		startPlan(db, ws.id, money.pending_plan);
		money.pending_plan = null;
	}
	if (p.kind === 'creation' || p.kind === 'renewal') {
		const from = Math.max(Date.now(), money.period_end ? Date.parse(money.period_end) : 0);
		money.period_end = new Date(from + 30 * DAY).toISOString();
	}
	money.status = 'active';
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
				.filter((w) => !on(ctx, 'credit') || w.credit > 0);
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
					.map(listed)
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
			const review = ctx.url.searchParams.get('review') === 'true';
			const items = newest(state(ctx.db).payments)
				.map(listed)
				.filter((p) => !review || p.review)
				.filter((p) => !status || p.status === status)
				.filter((p) => !kind || p.kind === kind)
				.filter((p) => !workspace || p.workspace.id === workspace);
			return json(200, paginate(ctx, items));
		}
	],
	[
		'GET',
		'/v1/admin/platform-payments/:payment',
		(ctx) => {
			requireOperator(ctx);
			return json(200, paymentOf(ctx));
		}
	],
	[
		'GET',
		'/v1/admin/platform-payments/:payment/proof',
		(ctx) => {
			requireOperator(ctx);
			const p = paymentOf(ctx);
			if (!p.proof) fail(404, 'not_found');
			const slip = sampleSlip(Number.parseInt(p.id.replaceAll('-', '').slice(0, 8), 16));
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
	[
		'POST',
		'/v1/admin/platform-payments/:payment/review',
		(ctx) => {
			requireOperator(ctx);
			const p = paymentOf(ctx);
			const decision = str(ctx.body, 'decision');
			const reason = str(ctx.body, 'reason').trim();
			validate([
				['decision', decision === 'approve' || decision === 'reject', 'invalid_value'],
				['reason', decision !== 'reject' || reason.length > 0, 'required'],
				['reason', reason.length <= 500, 'too_long']
			]);
			if (!p.review) fail(409, 'conflict');
			const approve = decision === 'approve';
			Object.assign(p, {
				review: false,
				status: approve ? 'paid' : 'expired',
				paid_at: approve ? new Date().toISOString() : null
			});
			if (approve) settle(ctx.db, p);
			audit(
				ctx,
				null,
				approve ? 'admin.platform_payment.approved' : 'admin.platform_payment.rejected',
				{ type: 'platform_payment', id: p.id, name: p.reference ?? p.id },
				{
					metadata: {
						workspace_id: p.workspace.id,
						amount: p.amount,
						currency: p.currency,
						...(reason ? { reason } : {})
					}
				}
			);
			return json(200, listed(p));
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
