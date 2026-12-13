import { describe, expect, it } from 'vitest';
import { demoDb, uuid, type MockDb } from './db';
import { handle } from './handlers';
import { monthOf } from './platform';

type Body = Record<string, unknown> & { code?: string; data?: Record<string, unknown>[] };

async function call(db: MockDb, method: string, path: string, body?: unknown) {
	const req = new Request(`http://localhost${path}`, {
		method,
		headers: body === undefined ? {} : { 'content-type': 'application/json' },
		body: body === undefined ? undefined : JSON.stringify(body)
	});
	const res = await handle(db, req, new URL(req.url));
	const text = await res.text();
	return { status: res.status, body: (text ? JSON.parse(text) : {}) as Body };
}

function as(db: MockDb, first: string): void {
	const account = db.accounts.find((a) => a.name.startsWith(first))!;
	account.mfa_enabled = true;
	const session = {
		id: uuid(),
		account_id: account.id,
		created_at: new Date().toISOString(),
		last_seen_at: new Date().toISOString(),
		ip: '127.0.0.1',
		user_agent: 'vitest'
	};
	db.sessions.push(session);
	db.current_session = session.id;
}

describe('mock platform billing', () => {
	it('counts months in WIB', () => {
		expect(monthOf(Date.parse('2026-11-30T16:59:59Z'))).toBe('2026-11');
		expect(monthOf(Date.parse('2026-11-30T17:00:00Z'))).toBe('2026-12');
	});

	it('changes the plan up at once and down next month, for owners only', async () => {
		const db = demoDb();
		const ws = db.workspaces[0].id;
		const path = `/v1/workspaces/${ws}/plan`;

		as(db, 'Budi');
		const seen = await call(db, 'GET', path);
		expect(seen.status).toBe(200);
		expect((seen.body.plan as { plan: string }).plan).toBe('pro');
		expect((seen.body.choices as { plan: string }[]).map((p) => p.plan)).toEqual([
			'free',
			'pro',
			'team'
		]);
		expect((await call(db, 'POST', path, { plan: 'team' })).status).toBe(403);
		expect((await call(db, 'GET', `/v1/workspaces/${ws}/invoices`)).status).toBe(403);

		as(db, 'Rani');
		expect((await call(db, 'POST', path, { plan: 'enterprise' })).status).toBe(422);
		const up = await call(db, 'POST', path, { plan: 'team' });
		expect((up.body.plan as { plan: string }).plan).toBe('team');
		const down = await call(db, 'POST', path, { plan: 'free' });
		expect((down.body.plan as { plan: string }).plan).toBe('team');
		expect((down.body.pending as { plan: string }).plan).toBe('free');
		const kept = await call(db, 'POST', path, { plan: 'team' });
		expect(kept.body.pending).toBeNull();
		expect(db.audit.slice(0, 2).map((e) => e.action)).toEqual([
			'workspace.plan_change_scheduled',
			'workspace.plan_changed'
		]);
	});

	it('meters usage, prices it on the plan and keeps the invoices', async () => {
		const db = demoDb();
		const ws = db.workspaces[0].id;
		as(db, 'Rani');
		const usage = await call(db, 'GET', `/v1/workspaces/${ws}/usage`);
		expect(usage.status).toBe(200);
		const lines = usage.body.lines as { kind: string; amount_idr: number }[];
		expect(lines[0]?.kind).toBe('plan');
		expect(usage.body.total_idr).toBe(lines.reduce((sum, line) => sum + line.amount_idr, 0));
		expect((usage.body.projects as unknown[]).length).toBeGreaterThan(0);
		expect((await call(db, 'GET', `/v1/workspaces/${ws}/usage?month=2999-01`)).status).toBe(422);

		const invoices = await call(db, 'GET', `/v1/workspaces/${ws}/invoices`);
		const invoice = invoices.body.data![0];
		expect(invoice.status).toBe('paid');
		const voided = await call(
			db,
			'POST',
			`/v1/admin/platform-invoices/${String(invoice.id)}/void`,
			{
				reason: 'test'
			}
		);
		expect(voided.status).toBe(409);
	});
});
