import { beforeEach, describe, expect, it } from 'vitest';
import type { DataApi, DataApiMetrics, DataApiObject } from '#lib/features/data-api/api.js';
import { recordStatement } from './data-api';
import { demoDb, uuid, type MockDb } from './db';
import { handle } from './handlers';

let db: MockDb;
let project: string;
let agent: string;

async function call<T = Record<string, unknown>>(
	method: string,
	path: string,
	body?: unknown,
	token?: string
): Promise<{ status: number; body: T }> {
	const req = new Request(`http://localhost${path}`, {
		method,
		headers: {
			...(body === undefined ? {} : { 'content-type': 'application/json' }),
			...(token ? { authorization: `Bearer ${token}` } : {})
		},
		body: body === undefined ? undefined : JSON.stringify(body)
	});
	const res = await handle(db, req, new URL(req.url));
	return { status: res.status, body: (await res.json()) as T };
}

const setting = async () => (await call<DataApi>('GET', `/v1/projects/${project}/data-api`)).body;

beforeEach(async () => {
	db = demoDb();
	const owner = db.accounts.find((a) => a.name.startsWith('Rani'))!;
	owner.mfa_enabled = true;
	const at = new Date().toISOString();
	const session = { id: uuid(), account_id: owner.id, created_at: at, last_seen_at: at };
	db.sessions.push({ ...session, ip: '127.0.0.1', user_agent: 'vitest' });
	db.current_session = session.id;
	const storefront = db.projects.find((p) => p.name === 'Storefront')!;
	project = storefront.id;
	const made = await call<{ token: string }>(
		'POST',
		`/v1/workspaces/${storefront.workspace_id}/tokens`,
		{ name: 'agent', scopes: ['projects:read', 'databases:write'] }
	);
	agent = made.body.token;
});

type Held = {
	id: string;
	status: string;
	code?: string;
	resource: { detail: string; data_api: Record<string, unknown> };
};
const ask = (change: Record<string, unknown>) =>
	call<Held>('PATCH', `/v1/projects/${project}/data-api`, change, agent);

describe('the mock of the Data API', () => {
	it("holds a token's request, and an approval makes the change in its name", async () => {
		const held = await ask({ enabled: true, server_bypasses_rls: true, anon_timeout_ms: 10_000 });
		expect(held.status).toBe(202);
		expect(held.body).toMatchObject({
			status: 'pending',
			action: 'data_api.update',
			resource: { environment_kind: 'production', data_api: { anon_timeout_ms: 10_000 } }
		});
		expect(held.body.resource.detail).toBe(
			"switch the Data API on; in production 2 tables open, 1 without a policy, 3 stay closed; the app's server skips RLS; time limits: visitors 10 s; schemas public"
		);
		// What it was asked over stays with the server.
		expect(held.body).not.toHaveProperty('value');
		expect(await setting()).toMatchObject({ enabled: false, anon_timeout_ms: 3000 });

		expect((await call('POST', `/v1/approvals/${held.body.id}/approve`)).status).toBe(200);
		expect(await setting()).toMatchObject({
			enabled: true,
			enabled_by: { type: 'token', name: 'agent' },
			anon_timeout_ms: 10_000
		});
		// Nothing to change: answered at once.
		expect((await ask({ enabled: true })).status).toBe(200);
	});

	it('refuses an approval when the setting has changed since, and leaves it to be rejected', async () => {
		const held = await ask({ max_rows: 5000 });
		await call('PATCH', `/v1/projects/${project}/data-api`, { user_timeout_ms: 20_000 });
		const refused = await call('POST', `/v1/approvals/${held.body.id}/approve`);
		expect([refused.status, refused.body.code]).toEqual([409, 'data_api_changed']);
		expect(await setting()).toMatchObject({ max_rows: 1000, user_timeout_ms: 20_000 });
		const left = await call<Held>('GET', `/v1/approvals/${held.body.id}`);
		expect(left.body.status).toBe('pending');
	});

	it('decides nothing for a token, and takes no limit outside 1 to 60 s', async () => {
		const fields = async (change: Record<string, unknown>) =>
			(await ask(change)).body as unknown as { errors: unknown };
		expect(await fields({ enabled: true })).toMatchObject({
			errors: [{ field: 'server_bypasses_rls', code: 'required' }]
		});
		expect(await fields({ anon_timeout_ms: 999, server_timeout_ms: 60_001 })).toMatchObject({
			errors: [
				{ field: 'anon_timeout_ms', code: 'out_of_range' },
				{ field: 'server_timeout_ms', code: 'out_of_range' }
			]
		});
	});

	it('says what opening another schema would give while only the first is served', async () => {
		await call('PATCH', `/v1/projects/${project}/data-api`, {
			enabled: true,
			server_bypasses_rls: true
		});
		const production = db.environments.find(
			(env) => env.project_id === project && env.kind === 'production'
		)!;
		const list = (query: string) =>
			call<{ data: DataApiObject[] }>(
				'GET',
				`/v1/projects/${project}/data-api/objects?environment_id=${production.id}${query}`
			);
		const events = (body: { data: DataApiObject[] }) => body.data.find((o) => o.name === 'events');
		// Granted by the project's own SQL with RLS off: open while it is served.
		expect(events((await list('')).body)).toMatchObject({ state: 'open', reason: 'rls_off' });
		expect((await list('&schemas=api')).body.data).toEqual([]);
	});

	it('has realtime for the project, and in it the tables that somebody has published', async () => {
		const production = db.environments.find(
			(e) => e.project_id === project && e.kind === 'production'
		)!;
		const database = db.databases.find((d) => d.environment_id === production.id)!;
		const published = async () => {
			const { body } = await call<{ data: DataApiObject[] }>(
				'GET',
				`/v1/projects/${project}/data-api/objects?environment_id=${production.id}`
			);
			return body.data.filter((o) => o.realtime).map((o) => o.name);
		};
		expect(await setting()).toMatchObject({ realtime: false });
		const change = { realtime: true };
		const switched = await call('PATCH', `/v1/projects/${project}/data-api`, change);
		expect(switched).toMatchObject({ status: 200, body: { realtime: true } });
		expect(await published()).toEqual([]);
		const held = await ask({ realtime_private_only: true });
		expect(held.body.resource.detail).toBe('change the Data API; realtime: private channels only');
		expect(await setting()).toMatchObject({ realtime_private_only: false });

		recordStatement(database, 'alter publication supabase_realtime add table public.orders;');
		recordStatement(database, 'alter publication supabase_realtime add table "public"."products"');
		expect(await published()).toEqual(['orders', 'products']);
		recordStatement(database, 'ALTER PUBLICATION supabase_realtime DROP TABLE orders;');
		expect(await published()).toEqual(['products']);
	});

	it("counts production's requests, and none where nobody has called", async () => {
		for (const env of db.environments.filter((e) => e.project_id === project)) {
			for (const [range, points] of [
				['1h', 60],
				['24h', 144],
				['7d', 168],
				['30d', 720]
			] as const) {
				const { status, body } = await call<DataApiMetrics>(
					'GET',
					`/v1/projects/${project}/data-api/metrics?environment_id=${env.id}&range=${range}`
				);
				expect(status).toBe(200);
				for (const series of [body.at, body.requests, body.errors_5xx, body.latency_p95_ms])
					expect(series).toHaveLength(points);
				const sum = body.requests.reduce<number>((all, n) => all + (n ?? 0), 0);
				expect(body.totals.requests).toBe(sum);
				expect(sum > 0).toBe(env.kind === 'production');
				expect(body.totals.latency_p95_ms === null).toBe(env.kind !== 'production');
			}
		}
	});
});
