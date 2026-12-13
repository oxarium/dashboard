/**
 * Ledgers of a workspace as the iteration 6 draft describes them (LG-01…LG-07): definitions,
 * one balance per user, entries that are never changed, and adjustments by hand under an
 * idempotency key.
 */
import type { Ledger, LedgerBalance, LedgerEntry } from '#lib/features/ledger/api.js';
import {
	empty,
	fail,
	json,
	now,
	paginate,
	requireRole,
	str,
	validate,
	workspaceById,
	type Ctx,
	type Handler
} from './context';
import { uuid, type MockDb } from './db';

type Definition = Omit<Ledger, 'accounts' | 'total'>;
export type MockLedgers = {
	ledgers: Definition[];
	balances: LedgerBalance[];
	entries: LedgerEntry[];
	/** Idempotency key → what it was first used for, and the entry it made. */
	keys: Record<string, { fingerprint: string; entry: string }>;
};

const NAME = /^[a-z][a-z0-9_]{0,29}$/;
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const iso = (ago: number) => new Date(Date.now() - ago).toISOString();

function stateOf(db: MockDb, workspaceId: string): MockLedgers {
	db.ledgers ??= {};
	return (db.ledgers[workspaceId] ??= { ledgers: [], balances: [], entries: [], keys: {} });
}

function view(state: MockLedgers, ledger: Definition): Ledger {
	const balances = state.balances.filter((b) => b.ledger === ledger.name);
	return {
		...ledger,
		accounts: balances.length,
		total: balances.reduce((sum, b) => sum + b.balance, 0)
	};
}

/** Writes one entry and moves the balance; the floor is checked first (LG-02). */
function move(
	state: MockLedgers,
	ledger: Definition,
	user: { id: string; email: string },
	direction: LedgerEntry['direction'],
	amount: number,
	extra: Partial<LedgerEntry>
): LedgerEntry | null {
	let account = state.balances.find((b) => b.ledger === ledger.name && b.user_id === user.id);
	const next = (account?.balance ?? 0) + (direction === 'credit' ? amount : -amount);
	const floor = ledger.allow_negative ? ledger.min_balance : 0;
	if (direction === 'debit' && next < floor) return null;
	const at = extra.created_at ?? now();
	if (!account) {
		account = {
			user_id: user.id,
			email: user.email,
			ledger: ledger.name,
			balance: 0,
			updated_at: at
		};
		state.balances.push(account);
	}
	account.balance = next;
	account.updated_at = at;
	const entry: LedgerEntry = {
		id: uuid(Date.parse(at)),
		ledger: ledger.name,
		user_id: user.id,
		email: user.email,
		direction,
		amount,
		balance_after: next,
		reason: '',
		reference: null,
		payment_id: null,
		project_id: null,
		actor: '',
		replayed: false,
		created_at: at,
		...extra
	};
	state.entries.unshift(entry);
	return entry;
}

/** Acme keeps prepaid credits for every project, and Checkout a store balance of its own. */
export function seedDemoLedgers(db: MockDb): void {
	db.ledgers = {};
	const storefront = db.projects.find((p) => p.name === 'Storefront');
	const checkout = db.projects.find((p) => p.name === 'Checkout');
	if (!storefront) return;
	const state = stateOf(db, storefront.workspace_id);
	const credits: Definition = {
		name: 'credits',
		unit: 'credits',
		scale: 0,
		scope: 'workspace',
		project_id: null,
		allow_negative: false,
		min_balance: 0,
		credit_by: 'projects',
		integrity: { status: 'ok', checked_at: iso(9 * HOUR) },
		created_at: iso(45 * DAY)
	};
	state.ledgers.push(credits);
	const pillars = db.pillars?.[storefront.id];
	const people = pillars?.users ?? [];
	// Top-ups that were paid put credits in; the app's backend takes them out as they are used.
	const topUps = (pillars?.payments ?? [])
		.filter((p) => p.kind === 'top_up' && p.paid_at && p.user_id)
		.toReversed();
	for (const [index, payment] of topUps.entries()) {
		const user = people.find((u) => u.id === payment.user_id);
		if (!user) continue;
		move(state, credits, user, 'credit', 500, {
			reason: 'Top-up',
			reference: payment.reference,
			payment_id: payment.id,
			project_id: storefront.id,
			actor: 'payment',
			created_at: payment.paid_at ?? payment.created_at
		});
		if (index % 3 !== 2)
			move(state, credits, user, 'debit', 40 + ((index * 37) % 260), {
				reason: 'Image generation',
				reference: `job-${1000 + index}`,
				project_id: storefront.id,
				actor: 'project backend',
				created_at: new Date(
					Math.min(Date.now() - HOUR, Date.parse(payment.paid_at ?? payment.created_at) + 5 * HOUR)
				).toISOString()
			});
	}
	state.entries.sort((a, b) => b.created_at.localeCompare(a.created_at));

	if (checkout) {
		state.ledgers.push({
			name: 'store_balance',
			unit: 'IDR',
			scale: 0,
			scope: 'project',
			project_id: checkout.id,
			allow_negative: true,
			min_balance: -100_000,
			credit_by: 'admins',
			integrity: { status: 'unchecked', checked_at: null },
			created_at: iso(3 * DAY)
		});
	}
}

/** The server's "no floor" (i64::MIN), as JSON numbers carry it. */
const NO_FLOOR = -9223372036854775808;

function ledgerOf(ctx: Ctx, min: 'viewer' | 'developer' | 'admin') {
	const ws = workspaceById(ctx, ctx.params.workspace);
	requireRole(ctx, ws.id, min);
	const state = stateOf(ctx.db, ws.id);
	const ledger = state.ledgers.find((l) => l.name === ctx.params.ledger);
	if (!ledger) return fail(404, 'not_found');
	return { ws, state, ledger };
}

export const ledgerRoutes: [method: string, pattern: string, handler: Handler][] = [
	[
		'GET',
		'/v1/workspaces/:workspace/ledgers',
		(ctx) => {
			const ws = workspaceById(ctx, ctx.params.workspace);
			requireRole(ctx, ws.id, 'viewer');
			const state = stateOf(ctx.db, ws.id);
			return json(200, { data: state.ledgers.map((ledger) => view(state, ledger)) });
		}
	],
	[
		'POST',
		'/v1/workspaces/:workspace/ledgers',
		(ctx) => {
			const ws = workspaceById(ctx, ctx.params.workspace);
			requireRole(ctx, ws.id, 'admin');
			const state = stateOf(ctx.db, ws.id);
			const name = str(ctx.body, 'name');
			const unit = str(ctx.body, 'unit').trim();
			const scale = ctx.body.scale === undefined ? 0 : Number(ctx.body.scale);
			const scope = ctx.body.scope === 'project' ? 'project' : 'workspace';
			const projectId = typeof ctx.body.project_id === 'string' ? ctx.body.project_id : null;
			const negative = ctx.body.allow_negative === true;
			// Like the server: negative allowed without a floor stores i64::MIN ("no floor").
			const floor = negative ? Number(ctx.body.min_balance ?? NO_FLOOR) : 0;
			validate([
				['name', NAME.test(name), 'invalid_format'],
				['unit', unit.length > 0, 'required'],
				['unit', unit.length <= 12, 'too_long'],
				['scale', Number.isInteger(scale) && scale >= 0 && scale <= 6, 'invalid_format'],
				[
					'project_id',
					scope === 'workspace' ||
						ctx.db.projects.some((p) => p.id === projectId && p.workspace_id === ws.id),
					'required'
				],
				['min_balance', Number.isInteger(floor) && floor <= 0, 'invalid_format']
			]);
			// The server answers both without field errors.
			if (state.ledgers.length >= 20) fail(409, 'conflict');
			if (state.ledgers.some((l) => l.name === name)) fail(409, 'name_taken');
			const created: Definition = {
				name,
				unit,
				scale,
				scope,
				project_id: scope === 'project' ? projectId : null,
				allow_negative: negative,
				min_balance: floor,
				credit_by: ctx.body.credit_by === 'projects' ? 'projects' : 'admins',
				integrity: { status: 'unchecked', checked_at: null },
				created_at: now()
			};
			state.ledgers.push(created);
			return json(201, view(state, created));
		}
	],
	[
		'PATCH',
		'/v1/workspaces/:workspace/ledgers/:ledger',
		(ctx) => {
			const { state, ledger } = ledgerOf(ctx, 'admin');
			const negative =
				typeof ctx.body.allow_negative === 'boolean'
					? ctx.body.allow_negative
					: ledger.allow_negative;
			const floor = !negative
				? 0
				: ctx.body.min_balance === undefined
					? ledger.allow_negative
						? ledger.min_balance
						: NO_FLOOR
					: Number(ctx.body.min_balance);
			validate([['min_balance', Number.isInteger(floor) && floor <= 0, 'invalid_format']]);
			ledger.allow_negative = negative;
			ledger.min_balance = floor;
			if (ctx.body.credit_by === 'admins' || ctx.body.credit_by === 'projects')
				ledger.credit_by = ctx.body.credit_by;
			return json(200, view(state, ledger));
		}
	],
	[
		'DELETE',
		'/v1/workspaces/:workspace/ledgers/:ledger',
		(ctx) => {
			const { state, ledger } = ledgerOf(ctx, 'admin');
			if (state.entries.some((e) => e.ledger === ledger.name)) fail(409, 'conflict');
			state.ledgers = state.ledgers.filter((l) => l !== ledger);
			return empty();
		}
	],
	[
		'GET',
		'/v1/workspaces/:workspace/ledgers/:ledger/balances',
		(ctx) => {
			const { state, ledger } = ledgerOf(ctx, 'developer');
			const userId = ctx.url.searchParams.get('user_id');
			return json(
				200,
				paginate(
					ctx,
					state.balances
						.filter((b) => b.ledger === ledger.name && (!userId || b.user_id === userId))
						.toSorted((a, b) => b.balance - a.balance)
				)
			);
		}
	],
	[
		'GET',
		'/v1/workspaces/:workspace/users/:user/balances',
		(ctx) => {
			const ws = workspaceById(ctx, ctx.params.workspace);
			requireRole(ctx, ws.id, 'developer');
			const state = stateOf(ctx.db, ws.id);
			const data = state.balances
				.filter((b) => b.user_id === ctx.params.user)
				.flatMap((b) => {
					const ledger = state.ledgers.find((l) => l.name === b.ledger);
					return ledger
						? [
								{
									ledger: ledger.name,
									project_id: ledger.project_id,
									unit: ledger.unit,
									balance: b.balance,
									updated_at: b.updated_at
								}
							]
						: [];
				});
			return json(200, { data });
		}
	],
	[
		'GET',
		'/v1/workspaces/:workspace/ledgers/:ledger/entries',
		(ctx) => {
			const { state, ledger } = ledgerOf(ctx, 'developer');
			const userId = ctx.url.searchParams.get('user_id');
			const projectId = ctx.url.searchParams.get('project_id');
			return json(
				200,
				paginate(
					ctx,
					state.entries.filter(
						(e) =>
							e.ledger === ledger.name &&
							(!userId || e.user_id === userId) &&
							(!projectId || e.project_id === projectId)
					)
				)
			);
		}
	],
	[
		'POST',
		'/v1/workspaces/:workspace/ledgers/:ledger/adjust',
		(ctx) => {
			const { ws, state, ledger } = ledgerOf(ctx, 'admin');
			const key = ctx.req.headers.get('idempotency-key') ?? '';
			const userId = str(ctx.body, 'user_id');
			const direction = ctx.body.direction === 'debit' ? 'debit' : 'credit';
			const amount = Number(ctx.body.amount);
			const reason = str(ctx.body, 'reason').trim();
			validate([
				['idempotency_key', key.length >= 8 && key.length <= 100, 'required'],
				[
					'direction',
					ctx.body.direction === 'credit' || ctx.body.direction === 'debit',
					'required'
				],
				['amount', Number.isInteger(amount) && amount >= 1, 'invalid_format'],
				['reason', reason.length > 0, 'required'],
				['reason', reason.length <= 200, 'too_long']
			]);
			// A user of this workspace: anyone a project of it knows.
			const user = ctx.db.projects
				.filter((p) => p.workspace_id === ws.id)
				.flatMap((p) => ctx.db.pillars?.[p.id]?.users ?? [])
				.find((u) => u.id === userId);
			if (!user) return fail(422, 'validation_failed', [{ field: 'user_id', code: 'not_found' }]);
			const fingerprint = JSON.stringify([ledger.name, userId, direction, amount, reason]);
			const seen = state.keys[key];
			if (seen) {
				if (seen.fingerprint !== fingerprint) fail(409, 'idempotency_key_reused');
				const first = state.entries.find((e) => e.id === seen.entry);
				if (first) return json(200, { ...first, replayed: true });
			}
			const entry = move(state, ledger, user, direction, amount, {
				reason,
				actor: ctx.principal?.kind === 'account' ? ctx.principal.account.name : 'token'
			});
			if (!entry) return fail(409, 'insufficient_balance');
			state.keys[key] = { fingerprint, entry: entry.id };
			return json(200, entry);
		}
	]
];
