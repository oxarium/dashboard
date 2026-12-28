import { describe, expect, it } from 'vitest';
import { demoDb, uuid, type MockDb } from './db';
import { handle } from './handlers';

type Body = Record<string, unknown> & { data?: Record<string, unknown>[] };

/** Signs in as a demo person by first name: Rani (owner), Sari (developer), Budi (viewer). */
function as(db: MockDb, first: string): void {
	const account = db.accounts.find((a) => a.name.startsWith(first))!;
	account.mfa_enabled = true;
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

/** The demo project that has services and a linked repository. */
function storefront(db: MockDb) {
	const project = db.projects.find((p) => p.name === 'Storefront')!;
	const production = db.environments.find(
		(e) => e.project_id === project.id && e.kind === 'production'
	)!;
	return { project, production };
}

const DIGEST = 'registry.example.com/acme/web@sha256:' + 'a'.repeat(64);

describe('service definitions', () => {
	it('lists what the project defines, and says what the file set', async () => {
		const db = demoDb();
		as(db, 'Rani');
		const { project } = storefront(db);
		const list = await call(db, 'GET', `/v1/projects/${project.id}/services`);
		expect(list.status).toBe(200);
		expect(list.body.data!.length).toBeGreaterThan(0);
		expect(list.body.data![0]).toMatchObject({ project_id: project.id, root: '.' });
		expect(list.body.data![0].config_keys_from_file).toEqual(['builder']);
	});

	it('creates, changes and deletes one; a taken or malformed name is refused', async () => {
		const db = demoDb();
		as(db, 'Rani');
		const { project } = storefront(db);
		const path = `/v1/projects/${project.id}/services`;
		expect((await call(db, 'POST', path, { name: 'Bad Name', kind: 'worker' })).status).toBe(422);
		const made = await call(db, 'POST', path, {
			name: 'mailer',
			kind: 'worker',
			root: 'apps/mailer',
			config: { builder: 'node', start: 'node index.js' }
		});
		expect(made.status).toBe(201);
		expect(made.body).toMatchObject({ name: 'mailer', kind: 'worker', root: 'apps/mailer' });
		expect((await call(db, 'POST', path, { name: 'mailer', kind: 'worker' })).body.code).toBe(
			'name_taken'
		);

		const id = made.body.id as string;
		const changed = await call(db, 'PATCH', `/v1/services/${id}`, { config: { port: 3000 } });
		expect(changed.body.config).toMatchObject({ builder: 'node', port: 3000 });
		expect((await call(db, 'PATCH', `/v1/services/${id}`, { config: { port: 0 } })).status).toBe(
			422
		);

		expect((await call(db, 'DELETE', `/v1/services/${id}`, { confirm_name: 'x' })).status).toBe(
			422
		);
		expect(
			(await call(db, 'DELETE', `/v1/services/${id}`, { confirm_name: 'mailer' })).status
		).toBe(204);
		expect((await call(db, 'GET', `/v1/services/${id}`)).status).toBe(404);
	});

	it('stops a service everywhere only when that was asked for', async () => {
		const db = demoDb();
		as(db, 'Rani');
		const { project, production } = storefront(db);
		const list = await call(db, 'GET', `/v1/projects/${project.id}/services`);
		const running = list.body.data![0];
		const path = `/v1/services/${running.id as string}`;
		const name = { confirm_name: running.name };
		expect((await call(db, 'DELETE', path, name)).status).toBe(409);
		expect((await call(db, 'DELETE', path, { ...name, everywhere: true })).status).toBe(204);
		const runtimes = await call(db, 'GET', `/v1/environments/${production.id}/services`);
		expect(runtimes.body.data!.map((one) => one.service_id)).not.toContain(running.id);
	});

	it('is read-only for a viewer', async () => {
		const db = demoDb();
		as(db, 'Budi');
		const { project } = storefront(db);
		const path = `/v1/projects/${project.id}/services`;
		expect((await call(db, 'GET', path)).status).toBe(200);
		expect((await call(db, 'POST', path, { name: 'mailer', kind: 'worker' })).status).toBe(403);
	});
});

describe('creating a deployment', () => {
	it('builds a branch of the linked repository, counted after the last one', async () => {
		const db = demoDb();
		as(db, 'Rani');
		const { production } = storefront(db);
		const path = `/v1/environments/${production.id}/deployments`;
		const before = (await call(db, 'GET', path)).body.data![0];
		const made = await call(db, 'POST', path, { source: { type: 'git', branch: 'main' } });
		expect(made.status).toBe(201);
		expect(made.body).toMatchObject({
			status: 'queued',
			number: (before.number as number) + 1,
			source: { type: 'git' }
		});
		expect((made.body.git as { branch: string }).branch).toBe('main');
		expect((await call(db, 'GET', path)).body.data![0].id).toBe(made.body.id);
	});

	it('takes images by digest for services the project defines', async () => {
		const db = demoDb();
		as(db, 'Rani');
		const { production } = storefront(db);
		const path = `/v1/environments/${production.id}/deployments`;
		const made = await call(db, 'POST', path, {
			source: { type: 'images', images: { web: DIGEST } }
		});
		expect(made.status).toBe(201);
		const builds = made.body.builds as { service_name: string; image: string }[];
		expect(builds).toHaveLength(1);
		expect(builds[0]).toMatchObject({ service_name: 'web', image: DIGEST });

		const tag = await call(db, 'POST', path, {
			source: { type: 'images', images: { web: 'registry.example.com/acme/web:latest' } }
		});
		expect(tag.status).toBe(422);
		const unknown = await call(db, 'POST', path, {
			source: { type: 'images', images: { nope: DIGEST } }
		});
		expect(unknown.status).toBe(422);
	});

	it('refuses a branch when no repository is linked', async () => {
		const db = demoDb();
		as(db, 'Rani');
		const { project, production } = storefront(db);
		await call(db, 'DELETE', `/v1/projects/${project.id}/repository`);
		const made = await call(db, 'POST', `/v1/environments/${production.id}/deployments`, {
			source: { type: 'git', branch: 'main' }
		});
		expect(made.body.code).toBe('repository_not_linked');
	});
});

describe('applied migrations', () => {
	it('lists the rows of _platform.migrations, oldest first', async () => {
		const db = demoDb();
		as(db, 'Rani');
		const database = db.databases.find((d) => d.kind === 'project' && d.catalog !== 'starter')!;
		const list = await call(db, 'GET', `/v1/databases/${database.id}/migrations`);
		expect(list.status).toBe(200);
		const rows = list.body.data as { name: string; sha256: string; applied_at: string }[];
		expect(rows.length).toBeGreaterThan(0);
		expect(rows[0].sha256).toMatch(/^[0-9a-f]{64}$/);
		expect(rows.map((row) => row.applied_at)).toEqual(rows.map((row) => row.applied_at).toSorted());
	});
});
