import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { demoDb, uuid, type MockDb } from './db';
import { handle } from './handlers';

type Body = Record<string, unknown> & {
	id?: string;
	state?: string;
	code?: string;
	approval_id?: string | null;
	status?: string;
	error?: { code: string } | null;
	report?: Record<string, Record<string, unknown>>;
};

const SECRET = 'Sup3r-s3cret-pw';
const url = (db = 'postgres') =>
	`postgresql://postgres:${SECRET}@db.abcd.supabase.co:5432/${db}?sslmode=require`;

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

function signIn(db: MockDb, first: string): void {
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

const later = (seconds: number) => vi.advanceTimersByTime(seconds * 1000);

describe('imports mock', () => {
	let db: MockDb;
	let project: string;

	beforeEach(() => {
		vi.useFakeTimers();
		vi.setSystemTime(new Date('2026-12-13T10:00:00Z'));
		db = demoDb();
		signIn(db, 'Rani');
		project = db.projects.find((p) => p.name === 'Billing API')!.id;
	});
	afterEach(() => vi.useRealTimers());

	it('walks an import to ready, holds the cutover for approval and completes it', async () => {
		const created = await call(db, 'POST', `/v1/projects/${project}/imports`, {
			supabase: { database_url: url() },
			vercel: { token: 'tok_12345678', project: 'storefront' }
		});
		expect(created.status).toBe(201);
		expect(created.body.state).toBe('queued');
		// Neither the response nor anything the mock keeps holds a secret.
		expect(JSON.stringify(created.body)).not.toContain(SECRET);
		expect(JSON.stringify(db)).not.toContain(SECRET);
		expect(JSON.stringify(db)).not.toContain('tok_12345678');
		const id = created.body.id!;

		const second = await call(db, 'POST', `/v1/projects/${project}/imports`, {
			vercel: { token: 'tok_12345678', project: 'x' }
		});
		expect(second.body.code).toBe('import_in_progress');

		later(6);
		const ready = await call(db, 'GET', `/v1/imports/${id}`);
		expect(ready.body.state).toBe('ready');
		expect(ready.body.report?.verification?.passed).toBe(true);
		expect(ready.body.report?.database?.restored).toBe(true);

		const held = await call(db, 'POST', `/v1/imports/${id}/cutover`);
		expect(held.status).toBe(202);
		expect(held.body).toMatchObject({ action: 'migration.cutover', status: 'pending' });
		expect((await call(db, 'GET', `/v1/imports/${id}`)).body.state).toBe('awaiting_approval');
		expect((await call(db, 'POST', `/v1/imports/${id}/cutover`)).body.code).toBe(
			'import_not_ready'
		);

		expect((await call(db, 'POST', `/v1/approvals/${held.body.id}/approve`)).status).toBe(200);
		expect((await call(db, 'GET', `/v1/imports/${id}`)).body.state).toBe('cutover_queued');
		// The connection to the source is not one to end while the import is open.
		expect((await call(db, 'DELETE', `/v1/imports/${id}/source`)).status).toBe(409);
		later(5);
		const done = await call(db, 'GET', `/v1/imports/${id}`);
		expect(done.body.state).toBe('completed');
		expect(done.body.report?.cutover).toHaveProperty('users');
		const prod = db.environments.find((e) => e.project_id === project && e.kind === 'production');
		expect(
			db.variables.some((v) => v.environment_id === prod!.id && v.key === 'RESEND_API_KEY')
		).toBe(true);
	});

	it('brings the sessions unless it is told not to, and erases the source on request', async () => {
		const cutOver = async (body?: unknown) => {
			const { body: created } = await call(db, 'POST', `/v1/projects/${project}/imports`, {
				supabase: { database_url: url() }
			});
			later(6);
			const held = await call(db, 'POST', `/v1/imports/${created.id}/cutover`, body);
			const detail = (held.body.resource as { detail?: string }).detail;
			await call(db, 'POST', `/v1/approvals/${held.body.id}/approve`);
			later(5);
			return { id: created.id!, detail };
		};
		const sessions = async (id: string) =>
			(await call(db, 'GET', `/v1/imports/${id}`)).body.report?.cutover?.sessions as Body;

		const all = await cutOver();
		expect(all.detail).toContain('with 140 sessions');
		expect(await sessions(all.id)).toMatchObject({
			wanted: true,
			written: 140,
			looks: { source_kept_until: expect.any(String) as string, source_erased_at: null }
		});
		expect((await call(db, 'DELETE', `/v1/imports/${all.id}/source`)).status).toBe(204);
		const ended = {
			looks: {
				source_kept_until: null,
				source_erased_at: expect.any(String) as string,
				ended_by: 'admin'
			}
		};
		expect(await sessions(all.id)).toMatchObject(ended);
		// A second time changes nothing.
		later(60);
		const before = await sessions(all.id);
		expect((await call(db, 'DELETE', `/v1/imports/${all.id}/source`)).status).toBe(204);
		expect(await sessions(all.id)).toEqual(before);

		const none = await cutOver({ sessions: false });
		expect(none.detail).toContain('without their sessions');
		expect(await sessions(none.id)).toEqual({ wanted: false, users: 0, written: 0, left: {} });
	});

	it('goes back to ready when the cutover is rejected, and expires after its time', async () => {
		vi.stubGlobal('sessionStorage', {
			getItem: (key: string) => (key === 'oxarium-mock-import-expiry-s' ? '60' : null)
		});
		try {
			const { body } = await call(db, 'POST', `/v1/projects/${project}/imports`, {
				supabase: { database_url: url() }
			});
			later(6);
			const held = await call(db, 'POST', `/v1/imports/${body.id}/cutover`);
			await call(db, 'POST', `/v1/approvals/${held.body.id}/reject`, { note: 'not yet' });
			expect((await call(db, 'GET', `/v1/imports/${body.id}`)).body.state).toBe('ready');
			later(61);
			expect((await call(db, 'GET', `/v1/imports/${body.id}`)).body.state).toBe('expired');
		} finally {
			vi.unstubAllGlobals();
		}
	});

	it('plays the failures the connection string and the token ask for', async () => {
		const refused = await call(db, 'POST', `/v1/projects/${project}/imports`, {
			vercel: { token: 'refused_123456', project: 'storefront' }
		});
		expect(refused.status).toBe(201);
		expect(refused.body).toMatchObject({ state: 'failed', preview_environment_id: null });
		expect(refused.body.error?.code).toBe('vercel_unauthorized');

		const mismatch = await call(db, 'POST', `/v1/projects/${project}/imports`, {
			supabase: { database_url: url('rows_mismatch') }
		});
		later(6);
		const ready = await call(db, 'GET', `/v1/imports/${mismatch.body.id}`);
		expect(ready.body.report?.verification?.passed).toBe(false);
		expect((await call(db, 'POST', `/v1/imports/${mismatch.body.id}/cancel`)).body.state).toBe(
			'canceled'
		);

		const unreachable = await call(db, 'POST', `/v1/projects/${project}/imports`, {
			supabase: { database_url: `postgresql://postgres:pw@unreachable.example.com/postgres` }
		});
		later(3);
		const failed = await call(db, 'GET', `/v1/imports/${unreachable.body.id}`);
		expect(failed.body.error?.code).toBe('source_unreachable');
	});

	it('checks the request like the server, field by field', async () => {
		const bad = await call(db, 'POST', `/v1/projects/${project}/imports`, {
			supabase: { database_url: 'postgresql://postgres:pw@10.0.0.4/postgres' },
			vercel: { token: 'x', project: 'my app' }
		});
		expect(bad.status).toBe(422);
		expect(bad.body.errors).toEqual([
			{ field: 'supabase.database_url', code: 'blocked_address' },
			{ field: 'vercel.token', code: 'invalid_format' },
			{ field: 'vercel.project', code: 'invalid_format' }
		]);
	});
});
