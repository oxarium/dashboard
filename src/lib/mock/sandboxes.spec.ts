import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Sandbox, SandboxPort } from '#lib/features/sandboxes/api.js';
import { demoDb, uuid, type MockDb } from './db';
import { handle } from './handlers';

/** Signs in as a demo person by first name: Rani (owner), Sari (developer), Budi (viewer). */
function as(db: MockDb, first: string): void {
	const account = db.accounts.find((a) => a.name.startsWith(first))!;
	const at = new Date().toISOString();
	const session = {
		id: uuid(),
		account_id: account.id,
		created_at: at,
		last_seen_at: at,
		ip: '127.0.0.1',
		user_agent: 'vitest'
	};
	db.sessions.push(session);
	db.current_session = session.id;
}

async function call<T>(db: MockDb, method: string, path: string, body?: unknown) {
	const req = new Request(`http://localhost${path}`, {
		method,
		headers: body === undefined ? {} : { 'content-type': 'application/json' },
		body: body === undefined ? undefined : JSON.stringify(body)
	});
	const res = await handle(db, req, new URL(req.url));
	const text = await res.text();
	return {
		status: res.status,
		body: (text ? JSON.parse(text) : {}) as T & {
			code?: string;
			errors?: { field: string; code: string; limit?: number }[];
		}
	};
}

function demo(environment = 'production') {
	const db = demoDb();
	as(db, 'Rani');
	const project = db.projects.find((one) => one.name === 'Storefront')!;
	const env = db.environments.find(
		(one) => one.project_id === project.id && one.name === environment
	)!;
	const base = `/v1/environments/${env.id}/sandboxes`;
	return {
		db,
		project,
		make: (body: object = {}) => call<Sandbox>(db, 'POST', base, body),
		one: (id: string) => call<Sandbox>(db, 'GET', `/v1/sandboxes/${id}`),
		list: async (state: string) =>
			(await call<{ data: Sandbox[] }>(db, 'GET', `${base}?state=${state}`)).body.data
	};
}

afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllGlobals();
});

describe('sandboxes', () => {
	it('one starts, runs, gets more time and ends when it is over', async () => {
		vi.useFakeTimers({ toFake: ['Date'], now: Date.now() });
		const { db, make, one, list } = demo('preview');
		const made = await make({ image: 'python:3.14-slim', timeout_s: 900 });
		expect(made.status).toBe(201);
		expect(made.body).toMatchObject({ state: 'starting', ends_at: null, memory_mb: 512 });
		const { id } = made.body;
		const early = await call(db, 'POST', `/v1/sandboxes/${id}/extend`, { timeout_s: 3600 });
		expect(early.body.code).toBe('sandbox_starting');

		vi.setSystemTime(Date.now() + 3_000);
		expect((await one(id)).body.state).toBe('running');
		expect((await list('running')).map((each) => each.id)).toEqual([id]);
		const later = await call<Sandbox>(db, 'POST', `/v1/sandboxes/${id}/extend`, {
			timeout_s: 3600
		});
		const ends = Date.parse(later.body.ends_at!);
		expect(ends - Date.now()).toBe(3600_000);
		// Asking for less takes nothing away.
		const less = await call<Sandbox>(db, 'POST', `/v1/sandboxes/${id}/extend`, { timeout_s: 60 });
		expect(Date.parse(less.body.ends_at!)).toBe(ends);

		vi.setSystemTime(ends + 1_000);
		expect((await one(id)).body).toMatchObject({ state: 'ended', end: 'time_over' });
		const port = await call(db, 'POST', `/v1/sandboxes/${id}/ports`, { port: 5173 });
		expect(port.body.code).toBe('sandbox_ended');
	});

	it('a port has one address, however often it is asked for', async () => {
		const { db } = demo();
		const { id } = db.sandboxes!.find((one) => one.memory_mb === 1024)!;
		const open = (port: number) =>
			call<SandboxPort>(db, 'POST', `/v1/sandboxes/${id}/ports`, { port });
		const first = (await open(5173)).body;
		expect(first.url).toBe(`${first.address}/?key=${first.key}`);
		expect((await open(5173)).body).toEqual(first);
		expect((await open(0)).body.errors).toEqual([{ field: 'port', code: 'out_of_range' }]);
	});

	it('they have so much memory together, and no more', async () => {
		const { db, make } = demo();
		const never = await make({ memory_mb: 4096 });
		expect(never.body.errors?.[0]).toMatchObject({
			field: 'memory_mb',
			code: 'does_not_fit',
			limit: 2048
		});
		// The two that live have 1,536 of it.
		expect((await make({ memory_mb: 1024 })).body.code).toBe('no_room');
		expect((await make({ memory_mb: 256 })).status).toBe(201);
		const setting = await call<{ values: { memory_mb: number } }>(
			db,
			'PUT',
			'/v1/instance/settings/sandboxes',
			{ memory_mb: 0 }
		);
		expect(setting.body.values.memory_mb).toBe(0);
		expect(db.sandboxes!.every((one) => one.state === 'ended')).toBe(true);
		expect((await make()).status).toBe(501);
		const meta = await call<{ features: string[]; cannot_sandbox: string }>(db, 'GET', '/v1/meta');
		expect(meta.body.cannot_sandbox).toBe('switched_off');
		expect(meta.body.features).not.toContain('sandboxes');
	});

	it('a project switched off has none, and those that live end at once', async () => {
		const { db, project, make, list } = demo();
		expect(await list('running')).toHaveLength(2);
		const settings = `/v1/projects/${project.id}/deploy-settings`;
		expect((await call(db, 'PATCH', settings, { sandboxes: 'off' })).body).toMatchObject({
			sandboxes: 'off',
			production_deploys: 'auto'
		});
		expect(await list('running')).toEqual([]);
		expect((await list('ended'))[0]?.end).toBe('switched_off');
		expect((await make()).status).toBe(403);
	});

	it("in production a developer goes into one's own only, and a viewer makes none", async () => {
		const { db, make } = demo();
		const { id } = db.sandboxes![0];
		as(db, 'Sari');
		expect((await call(db, 'DELETE', `/v1/sandboxes/${id}`)).status).toBe(403);
		const own = await make({ memory_mb: 256 });
		expect((await call(db, 'DELETE', `/v1/sandboxes/${own.body.id}`)).status).toBe(204);
		as(db, 'Budi');
		expect((await make()).status).toBe(403);
		expect((await call(db, 'GET', `/v1/sandboxes/${id}`)).status).toBe(200);
	});

	it('a server from before them says nothing of them', async () => {
		vi.stubGlobal('sessionStorage', {
			getItem: (key: string) => (key === 'oxarium-mock-sandboxes' ? '0' : null)
		});
		const { db } = demo();
		const meta = await call<{ features: string[] }>(db, 'GET', '/v1/meta');
		expect(meta.body).not.toHaveProperty('cannot_sandbox');
		expect(meta.body.features).not.toContain('sandboxes');
	});
});
