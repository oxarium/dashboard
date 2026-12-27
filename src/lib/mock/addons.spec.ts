import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Addon, AddonCheck } from '#lib/features/addons/api.js';
import type { AppInstalled } from '#lib/features/apps/api.js';
import type { ServiceRuntime } from '#lib/features/compute/api.js';
import type { Variable } from '#lib/api/types.js';
import { demoDb, uuid, type MockDb } from './db';
import { handle } from './handlers';

/** Signs in as a demo person by first name: Rani (owner), Budi (viewer). */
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
			errors?: { field: string; code: string }[];
		}
	};
}

function demo() {
	const db = demoDb();
	as(db, 'Rani');
	const project = db.projects.find((one) => one.name === 'Storefront')!;
	const env = db.environments.find(
		(one) => one.project_id === project.id && one.kind === 'production'
	)!;
	const base = `/v1/environments/${env.id}`;
	return {
		db,
		project,
		base,
		add: (slug: string, more: object = {}) =>
			call<Addon>(db, 'POST', `${base}/addons`, { slug, ...more }),
		check: (slug: string, more: object = {}) =>
			call<AddonCheck>(db, 'POST', `${base}/addons/check`, { slug, ...more }),
		list: async () => (await call<{ data: Addon[] }>(db, 'GET', `${base}/addons`)).body.data,
		services: async () =>
			(await call<{ data: ServiceRuntime[] }>(db, 'GET', `${base}/services`)).body.data,
		variables: async () =>
			(await call<{ data: Variable[] }>(db, 'GET', `${base}/variables`)).body.data
	};
}

afterEach(() => vi.useRealTimers());

describe('add-ons in the mock', () => {
	it('gives the project variables and leaves its services running', async () => {
		vi.useFakeTimers({ toFake: ['Date'] });
		const { add, services, variables, list } = demo();
		const before = (await services()).map((one) => [one.service_id, one.deployment_id]);
		const { status, body } = await add('redis');
		expect(status).toBe(201);
		expect(body).toMatchObject({ name: 'redis', title: 'Redis', deployment_id: null });
		expect(body.variables).toEqual([
			{
				name: 'REDIS_URL',
				key: 'REDIS_URL',
				text: expect.stringContaining('••••••••@redis:6379') as string
			}
		]);
		expect((await variables()).find((one) => one.key === 'REDIS_URL')).toMatchObject({
			managed: true,
			addon: { id: body.id, name: 'redis' }
		});
		vi.setSystemTime(Date.now() + 30_000);
		const now = await services();
		expect(now.filter((one) => one.addon?.id === body.id).map((one) => one.status)).toEqual([
			'running'
		]);
		const own = now.filter((one) => !one.addon);
		expect(own.map((one) => [one.service_id, one.deployment_id])).toEqual(before);
		// They get it when they start again, and say so.
		expect(own.some((one) => one.config_stale)).toBe(true);
		expect((await list())[0]?.deployment_id).not.toBeNull();
	});

	it('finds names that are free, and refuses those that are not', async () => {
		const { add, check } = demo();
		await add('redis');
		const { body } = await check('redis');
		expect(body.name).toBe('redis-2');
		expect(body.gives.map((one) => one.key)).toEqual(['REDIS_2_REDIS_URL']);
		const taken = await check('redis', { name: 'redis', variables: { REDIS_URL: 'CACHE_URL' } });
		expect([taken.status, taken.body.errors?.[0]]).toEqual([
			422,
			expect.objectContaining({ field: 'name', code: 'taken' })
		]);
		const key = await check('redis', { variables: { REDIS_URL: 'REDIS_URL' } });
		expect(key.body.errors?.[0]).toMatchObject({ field: 'variables.REDIS_URL', code: 'taken' });
		expect((await add('redis', { name: 'redis' })).body.code).toBe('name_taken');
	});

	it('takes its variables back at once and keeps its data for a day', async () => {
		vi.useFakeTimers({ toFake: ['Date'] });
		const { db, add, list, variables } = demo();
		const { id } = (await add('mysql', { variables: { MYSQL_HOST: 'DB_HOST' } })).body;
		const wrong = await call(db, 'DELETE', `/v1/addons/${id}`, { confirm_name: 'redis' });
		expect(wrong.body.code).toBe('confirmation_mismatch');
		const gone = await call(db, 'DELETE', `/v1/addons/${id}`, { confirm_name: 'mysql' });
		expect(gone.status).toBe(204);
		expect((await variables()).some((one) => one.addon)).toBe(false);
		expect((await list())[0]?.purge_at).not.toBeNull();

		const back = await call<Addon>(db, 'POST', `/v1/addons/${id}/recover`);
		expect(back.body).toMatchObject({ id, name: 'mysql', removed_at: null });
		expect(back.body.variables.map((one) => one.key)).toContain('DB_HOST');

		await call(db, 'DELETE', `/v1/addons/${id}`, { confirm_name: 'mysql' });
		vi.setSystemTime(Date.now() + 25 * 3_600_000);
		expect(await list()).toEqual([]);
	});

	it('shows a password only to an admin who asks', async () => {
		const { db, add } = demo();
		const { id } = (await add('redis')).body;
		type Revealed = { data: { key: string; value: string }[] };
		const open = await call<Revealed>(db, 'POST', `/v1/addons/${id}/variables/reveal`);
		expect(open.body.data[0]?.value).toMatch(/^redis:\/\/default:\w{12,}@redis:6379/);
		as(db, 'Budi');
		expect((await call(db, 'POST', `/v1/addons/${id}/variables/reveal`)).status).toBe(403);
		expect((await call<Addon>(db, 'GET', `/v1/addons/${id}`)).body.variables[0]?.text).toContain(
			'••••••••'
		);
	});

	it('gives every new preview one like it, empty and of its own', async () => {
		const { db, project, add } = demo();
		await add('redis');
		await add('valkey', { name: 'cache', previews: 'none' });
		const made = await call<{ id: string }>(db, 'POST', `/v1/projects/${project.id}/environments`, {
			name: 'pr-7'
		});
		expect(made.status).toBe(201);
		const path = `/v1/environments/${made.body.id}/addons`;
		const { data } = (await call<{ data: Addon[] }>(db, 'GET', path)).body;
		expect(data.map((one) => one.name)).toEqual(['redis']);
		// Nobody adds to a preview: it has what production has.
		expect((await call(db, 'POST', path, { slug: 'mysql' })).body.code).toBe('not_in_preview');
	});

	it('leaves an app from the store as its compose file says', async () => {
		const { db, project } = demo();
		const made = await call<AppInstalled>(
			db,
			'POST',
			`/v1/workspaces/${project.workspace_id}/apps`,
			{ slug: 'memos', name: 'Memos' }
		);
		const env = db.environments.find((one) => one.project_id === made.body.project.id)!;
		const refused = await call(db, 'POST', `/v1/environments/${env.id}/addons`, { slug: 'redis' });
		expect([refused.status, refused.body.code]).toEqual([409, 'conflict']);
	});
});
