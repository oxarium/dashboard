import { describe, expect, it } from 'vitest';
import type { components } from '#lib/api/schema.js';
import { demoDb, uuid, type MockDb } from './db';
import { handle } from './handlers';

type Summary = components['schemas']['ProjectSummary'];

function signIn(db: MockDb): void {
	const account = db.accounts.find((a) => a.name.startsWith('Rani'))!;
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

async function get(db: MockDb, path: string) {
	const req = new Request(`http://localhost${path}`);
	const res = await handle(db, req, new URL(req.url));
	return { status: res.status, body: (await res.json()) as Summary };
}

describe('project summary', () => {
	it('answers production by default, with every environment that has a database', async () => {
		const db = demoDb();
		signIn(db);
		const project = db.projects.find((p) =>
			db.databases.some((d) => d.kind === 'project' && d.project_id === p.id)
		)!;
		const production = db.environments.find(
			(e) => e.project_id === project.id && e.kind === 'production'
		)!;
		const { status, body } = await get(db, `/v1/projects/${project.id}/summary`);
		expect(status).toBe(200);
		expect(body.environment_id).toBe(production.id);
		expect(body.databases.length).toBe(
			db.databases.filter((d) => d.kind === 'project' && d.project_id === project.id).length
		);
		expect(body.database?.id ?? null).toBe(
			body.databases.find((d) => d.environment_id === production.id)?.id ?? null
		);
		expect(body.compute).not.toBeNull();
		// The demo workspace has sign-in on: the auth pillar counts the project's users.
		expect((body.auth as { users: number } | null)?.users).toBeGreaterThan(0);
	});

	it('counts the services of the environment asked for', async () => {
		const db = demoDb();
		signIn(db);
		const [projectId, state] = Object.entries(db.compute ?? {}).find(
			([, compute]) => compute.runtimes.length > 0
		)!;
		const environmentId = state.runtimes[0].environment_id;
		const { body } = await get(
			db,
			`/v1/projects/${projectId}/summary?environment_id=${environmentId}`
		);
		expect(body.compute?.services).toBe(
			state.runtimes.filter((r) => r.environment_id === environmentId).length
		);
	});

	it('is 404 for an environment of another project', async () => {
		const db = demoDb();
		signIn(db);
		const [first, second] = db.projects;
		const other = db.environments.find((e) => e.project_id === second.id)!;
		const { status } = await get(db, `/v1/projects/${first.id}/summary?environment_id=${other.id}`);
		expect(status).toBe(404);
	});
});
