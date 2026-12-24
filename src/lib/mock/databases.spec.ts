import type { Database, DatabaseMetrics } from '#lib/api/types.js';
import { describe, expect, it, onTestFinished, vi } from 'vitest';
import { demoDb, uuid, type MockDatabase, type MockDb } from './db';
import {
	TIMING,
	changeExtension,
	checkRestoreTarget,
	createDatabase,
	databaseView,
	requestBackup,
	startMove,
	startRestore,
	tickDatabases,
	touch
} from './databases';
import { overviewView, tick } from './fleet';
import { DEMO_PENDING_UPDATE } from './database-demo';
import { handle } from './handlers';

const AGENT = 'oxt_7hQmDemoSecretNotReal';
type Body = Record<string, unknown> & {
	code?: string;
	status?: string;
	data?: Record<string, unknown>[];
};

async function call(
	db: MockDb,
	method: string,
	path: string,
	options: { body?: unknown; token?: string; headers?: Record<string, string> } = {}
): Promise<{ status: number; body: Body }> {
	const headers: Record<string, string> = { ...options.headers };
	if (options.body !== undefined) headers['content-type'] = 'application/json';
	if (options.token) headers.authorization = `Bearer ${options.token}`;
	const req = new Request(`http://localhost${path}`, {
		method,
		headers,
		body: options.body === undefined ? undefined : JSON.stringify(options.body)
	});
	const res = await handle(db, req, new URL(req.url));
	const text = await res.text();
	return { status: res.status, body: (text ? JSON.parse(text) : {}) as Body };
}

/** Signs in as a demo person: Rani (owner), Dimas (admin), Sari (developer), Budi (viewer). */
function as(db: MockDb, first: string): void {
	const account = db.accounts.find((a) => a.name.startsWith(first))!;
	// Dimas is an admin without two-step verification; turn it on so he can make changes.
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

const byRef = (db: MockDb, ref: string) => db.databases.find((d) => d.ref === ref)!;
const env = (db: MockDb, project: string, name: string) => {
	const p = db.projects.find((x) => x.name === project)!;
	return db.environments.find((e) => e.project_id === p.id && e.name === name)!;
};
const STOREFRONT = 'k3x9p2m7q4r8tz';
const PREVIEW = 'p7d2m9w4c6h1qa';
const CHECKOUT = 'c8v3n6b2x5z1ka';

/** Advances fleet and databases together in small steps. */
function run(db: MockDb, from: number, ms: number): number {
	for (let t = from; t <= from + ms; t += 250) {
		tick(db, t);
		tickDatabases(db, t);
	}
	return from + ms;
}

function freshDatabase(db: MockDb, t0: number): MockDatabase {
	const target = env(db, 'Storefront', 'feat-onboarding');
	return createDatabase(
		db,
		{
			kind: 'project',
			workspace_id: db.workspaces[0].id,
			project_id: target.project_id,
			environment_id: target.id,
			catalog: 'starter'
		},
		t0
	);
}

describe('mock databases: demo data', () => {
	it('seeds the documented databases, logins and approvals', () => {
		const db = demoDb();
		expect(db.databases.map((d) => [d.ref, d.tier, d.status])).toEqual([
			[STOREFRONT, 'paid', 'ready'],
			[PREVIEW, 'free', 'sleeping'],
			[CHECKOUT, 'free', 'ready'],
			['r2t5y8u1i4o7pe', 'free', 'failed']
		]);
		const host = (d: MockDatabase) => db.nodes.find((n) => n.id === d.instance?.node_id)?.hostname;
		expect(host(byRef(db, STOREFRONT))).toBe('db-paid-1');
		expect(host(byRef(db, PREVIEW))).toBe('db-free-1');
		expect(host(byRef(db, CHECKOUT))).toBe('db-free-1');
		expect(byRef(db, 'r2t5y8u1i4o7pe').instance).toBeNull();
		const view = databaseView(db, byRef(db, STOREFRONT));
		expect(view.backup.mode).toBe('pitr');
		expect(Date.now() - Date.parse(view.backup.earliest_restore_at!)).toBeGreaterThan(
			6.9 * 86_400_000
		);
		expect(Date.now() - Date.parse(view.backup.latest_restore_at!)).toBeLessThan(60_000);
		expect(view.connections).toBe(4);
		expect(databaseView(db, byRef(db, PREVIEW)).backup.mode).toBe('daily');
		expect(byRef(db, PREVIEW).backups).toHaveLength(7);
		expect(db.db_sessions).toHaveLength(1);
		const pending = db.approvals.filter(
			(a) => a.action.startsWith('database.') && a.status === 'pending'
		);
		expect(pending.map((a) => a.action).sort()).toEqual(['database.query', 'database.restore']);
		expect(pending.find((a) => a.action === 'database.query')!.resource.detail).toBe(
			DEMO_PENDING_UPDATE.slice(0, 300)
		);
		const vars = db.variables.filter(
			(v) => v.environment_id === env(db, 'Storefront', 'production').id
		);
		expect(vars.find((v) => v.key === 'DATABASE_URL')?.managed).toBe(true);
		expect(vars.find((v) => v.key === 'DATABASE_MIGRATION_URL')?.managed).toBe(true);
		const onboarding = env(db, 'Storefront', 'feat-onboarding');
		expect(db.databases.some((d) => d.environment_id === onboarding.id)).toBe(false);
	});

	it('shows database instances on their servers and counts their memory', async () => {
		const db = demoDb();
		const node = db.nodes.find((n) => n.hostname === 'db-free-1')!;
		const res = await call(db, 'GET', `/v1/admin/nodes/${node.id}`);
		const instances = res.body.instances as {
			workload_name: string;
			state: string;
			workload_id: string;
		}[];
		const postgres = instances.filter((i) => i.workload_name === 'postgres');
		expect(postgres.map((i) => i.state).sort()).toEqual(['running', 'sleeping']);
		expect(postgres.map((i) => i.workload_id)).toContain(byRef(db, CHECKOUT).id);
		const admin = await call(db, 'GET', `/v1/admin/databases/${byRef(db, CHECKOUT).id}`);
		expect(admin.body.instance_id).toBe(byRef(db, CHECKOUT).instance!.id);
		expect(admin.body.node_hostname).toBe('db-free-1');
		// The fleet tick keeps them (they belong to no workload), and the fleet looks as before:
		// one workload that can't be placed (ingress on edge).
		tick(db);
		expect(byRef(db, CHECKOUT).instance).not.toBeNull();
		const overview = overviewView(db);
		expect(overview.workloads.unschedulable).toBe(1);
		expect(overview.pools.map((p) => p.pool)).toContain('db-paid');
		expect(db.nodes.filter((n) => n.pool === 'compute').map((n) => n.hostname)).toEqual([
			'compute-1',
			'compute-2',
			'compute-3'
		]);
	});
});

describe('mock databases: lifecycle with injected time', () => {
	it('provisions, writes managed variables, sleeps when idle and wakes on use', () => {
		const db = demoDb();
		const t0 = Date.now();
		const database = freshDatabase(db, t0);
		expect(database.status).toBe('provisioning');
		const node = db.nodes.find((n) => n.id === database.instance!.node_id)!;
		expect(node.pool).toBe('db-free');
		const vars = db.variables.filter((v) => v.environment_id === database.environment_id);
		expect(
			vars
				.filter((v) => v.managed)
				.map((v) => v.key)
				.sort()
		).toEqual(['DATABASE_MIGRATION_URL', 'DATABASE_URL']);
		run(db, t0, TIMING.provision - 250);
		expect(database.status).toBe('provisioning');
		run(db, t0 + TIMING.provision - 250, 250);
		expect(database.status).toBe('ready');
		expect(database.instance!.state).toBe('running');
		expect(database.backups).toHaveLength(1);
		expect(databaseView(db, database, t0 + 3_000).sleep_after_s).toBe(3600);

		let t = run(db, t0 + TIMING.provision, 85_000);
		expect(database.status).toBe('ready');
		t = run(db, t, 10_000);
		expect(database.status).toBe('sleeping');
		expect(database.instance!.state).toBe('sleeping');
		expect(touch(database, t)).toEqual({ woke: true });
		expect(database.status).toBe('ready');
		// Paid databases and databases with connected clients stay awake.
		run(db, t, 200_000);
		expect(byRef(db, STOREFRONT).status).toBe('ready');
		expect(byRef(db, CHECKOUT).status).toBe('ready');
	});

	it('restores and moves make-before-break, then deletes', () => {
		const db = demoDb();
		const database = byRef(db, CHECKOUT);
		const t0 = Date.now();
		const old = database.instance!.id;
		expect(startRestore(db, database, t0)).toBe(true);
		expect(database.status).toBe('restoring');
		run(db, t0, TIMING.restore - 250);
		expect(database.status).toBe('restoring');
		let t = run(db, t0 + TIMING.restore - 250, 250);
		expect(database.status).toBe('ready');
		expect(database.instance!.id).not.toBe(old);

		const target = db.nodes.find((n) => n.hostname === 'db-free-2')!;
		startMove(db, database, target, t);
		expect(database.status).toBe('moving');
		t = run(db, t, TIMING.move);
		expect(database.status).toBe('ready');
		expect(database.instance!.node_id).toBe(target.id);

		database.status = 'deleting';
		database.since = t;
		run(db, t, TIMING.delete);
		expect(db.databases.includes(database)).toBe(false);
	});

	it('fails while its server is down and recovers when it reports again', () => {
		const db = demoDb();
		const database = byRef(db, STOREFRONT);
		const node = db.nodes.find((n) => n.id === database.instance!.node_id)!;
		const t0 = Date.now();
		node.alive = false;
		node.last_report_at = new Date(t0 - 3 * 60_000).toISOString();
		run(db, t0, 250);
		expect([database.status, database.status_message]).toEqual(['failed', 'node_down']);
		node.alive = true;
		run(db, t0 + 500, 250);
		expect([database.status, database.status_message]).toEqual(['ready', null]);
	});

	it('installs and drops extensions in the background, and takes backups', () => {
		const db = demoDb();
		const database = byRef(db, CHECKOUT);
		const t0 = Date.now();
		changeExtension(database, 'vector', true, t0);
		expect(database.extensions).toContain('vector');
		expect(database.installed).not.toContain('vector');
		run(db, t0, TIMING.extension);
		expect(database.installed).toContain('vector');
		changeExtension(database, 'pgcrypto', false, t0 + 3_000);
		expect(database.extensions).not.toContain('pgcrypto');
		run(db, t0 + 3_000, TIMING.extension - 250);
		expect(database.installed).toContain('pgcrypto');
		run(db, t0 + 3_000 + TIMING.extension - 250, 250);
		expect(database.installed).not.toContain('pgcrypto');

		const before = database.backups.at(-1)!.name;
		requestBackup(database, t0);
		run(db, t0 + 5_000, 250);
		expect(database.backups.at(-1)!.name).not.toBe(before);
		expect(database.backups).toHaveLength(7);
	});

	it('checks restore targets against the window and the backup mode', () => {
		const db = demoDb();
		const paid = byRef(db, STOREFRONT);
		const free = byRef(db, PREVIEW);
		const hour = new Date(Date.now() - 3_600_000).toISOString();
		expect(checkRestoreTarget(paid, { time: hour })).toBeNull();
		expect(checkRestoreTarget(paid, { time: '2020-01-01T00:00:00Z' })).toBe('out_of_range');
		expect(checkRestoreTarget(paid, { time: new Date(Date.now() + 60_000).toISOString() })).toBe(
			'out_of_range'
		);
		expect(checkRestoreTarget(free, { time: hour })).toBe('daily_mode');
		expect(checkRestoreTarget(free, { backup: free.backups[0].name })).toBeNull();
		expect(checkRestoreTarget(free, { backup: 'base_nope' })).toBe('out_of_range');
	});
});

describe('mock databases: API', () => {
	it('announces the feature and creates a database once per environment', async () => {
		const db = demoDb();
		expect((await call(db, 'GET', '/v1/meta')).body.features).toContain('databases');
		const target = env(db, 'Storefront', 'feat-onboarding');
		const created = await call(db, 'POST', `/v1/environments/${target.id}/database`);
		expect(created.status).toBe(201);
		expect(created.body).toMatchObject({ status: 'provisioning', tier: 'free', kind: 'project' });
		expect(created.body.ref).toMatch(/^[a-z][a-z0-9]{13}$/);
		const again = await call(db, 'POST', `/v1/environments/${target.id}/database`);
		expect([again.status, again.body.code]).toEqual([409, 'database_exists']);
		// Managed variables: listed as such, and people cannot change or delete them.
		const vars = await call(db, 'GET', `/v1/environments/${target.id}/variables`);
		const managed = (vars.body.data as { key: string; managed: boolean }[]).filter(
			(v) => v.managed
		);
		expect(managed.map((v) => v.key).sort()).toEqual(['DATABASE_MIGRATION_URL', 'DATABASE_URL']);
		const put = await call(db, 'PUT', `/v1/environments/${target.id}/variables/DATABASE_URL`, {
			body: { value: 'postgres://elsewhere' }
		});
		expect([put.status, put.body.code]).toEqual([409, 'variable_managed']);
		const del = await call(db, 'DELETE', `/v1/environments/${target.id}/variables/DATABASE_URL`);
		expect([del.status, del.body.code]).toEqual([409, 'variable_managed']);
		const schema = await call(db, 'GET', `/v1/databases/${String(created.body.id)}/schema`);
		expect([schema.status, schema.body.code]).toEqual([409, 'database_not_ready']);
	});

	it('enforces production rules: developer vs admin', async () => {
		const db = demoDb();
		const prod = byRef(db, STOREFRONT).id;
		const preview = byRef(db, PREVIEW).id;
		const write = { sql: "update orders set status = 'paid' where id = 1", read_only: false };
		as(db, 'Sari');
		expect(
			(await call(db, 'POST', `/v1/databases/${prod}/query`, { body: { sql: 'select 1' } })).status
		).toBe(200);
		expect((await call(db, 'POST', `/v1/databases/${prod}/query`, { body: write })).status).toBe(
			403
		);
		expect(
			(await call(db, 'POST', `/v1/databases/${prod}/sessions`, { body: { role: 'migration' } }))
				.status
		).toBe(403);
		expect((await call(db, 'POST', `/v1/databases/${prod}/backups`)).status).toBe(403);
		const woke = await call(db, 'POST', `/v1/databases/${preview}/query`, { body: write });
		expect(woke.status).toBe(200);
		expect(woke.body.command_tag).toMatch(/^UPDATE \d+$/);
		expect(woke.body.duration_ms).toBeGreaterThanOrEqual(TIMING.wake);
		expect(byRef(db, PREVIEW).status).toBe('ready');
		expect(
			(
				await call(db, 'PATCH', `/v1/databases/${preview}`, {
					body: { statement_timeout_ms: 5000 }
				})
			).status
		).toBe(403);

		as(db, 'Budi');
		expect((await call(db, 'GET', `/v1/databases/${prod}`)).status).toBe(200);
		expect(
			(await call(db, 'POST', `/v1/databases/${prod}/query`, { body: { sql: 'select 1' } })).status
		).toBe(403);

		as(db, 'Dimas');
		const admin = await call(db, 'POST', `/v1/databases/${prod}/query`, { body: write });
		expect(admin.status).toBe(200);
		const audited = db.audit.find((e) => e.action === 'database.query');
		expect(audited?.metadata).toMatchObject({ statement: write.sql, read_only: false });
		const patched = await call(db, 'PATCH', `/v1/databases/${prod}`, {
			body: { statement_timeout_ms: 5000 }
		});
		expect(patched.body.statement_timeout_ms).toBe(5000);
	});

	it('answers query_failed problems with SQLSTATE and position', async () => {
		const db = demoDb();
		const id = byRef(db, STOREFRONT).id;
		const res = await call(db, 'POST', `/v1/databases/${id}/query`, {
			body: { sql: 'select * from nope' }
		});
		expect(res.status).toBe(422);
		expect(res.body).toMatchObject({
			code: 'query_failed',
			sqlstate: '42P01',
			position: 15,
			detail: 'relation "nope" does not exist'
		});
		const big = await call(db, 'POST', `/v1/databases/${id}/query`, {
			body: { sql: 'select * from events', max_rows: 5000 }
		});
		expect(big.body).toMatchObject({ row_count: 5000, truncated: true });
		const ro = await call(db, 'POST', `/v1/databases/${id}/query`, {
			body: { sql: 'delete from orders' }
		});
		expect(ro.body).toMatchObject({ sqlstate: '25006' });
		expect(ro.body).not.toHaveProperty('position');
	});

	it('holds token changes on production for approval; X-Approval-Id is single use', async () => {
		const db = demoDb();
		const id = byRef(db, STOREFRONT).id;
		const sql = "UPDATE orders SET notes = 'checked' WHERE id = 7";
		// Read-only work never waits.
		const read = await call(db, 'POST', `/v1/databases/${id}/query`, {
			token: AGENT,
			body: { sql: 'select count(*) from orders' }
		});
		expect(read.body.rows).toEqual([['2500']]);
		const readonlyLogin = await call(db, 'POST', `/v1/databases/${id}/sessions`, {
			token: AGENT,
			body: { role: 'readonly', ttl_s: 600 }
		});
		expect(readonlyLogin.status).toBe(201);

		const held = await call(db, 'POST', `/v1/databases/${id}/query`, {
			token: AGENT,
			body: { sql, read_only: false }
		});
		expect(held.status).toBe(202);
		expect(held.body).toMatchObject({ action: 'database.query', status: 'pending' });
		expect(held.body.resource).toMatchObject({
			key: null,
			database_id: id,
			database_ref: STOREFRONT,
			detail: sql
		});
		expect(held.body).not.toHaveProperty('payload');
		const approvalId = String(held.body.id);
		const early = await call(db, 'POST', `/v1/databases/${id}/query`, {
			token: AGENT,
			headers: { 'x-approval-id': approvalId },
			body: { sql, read_only: false }
		});
		expect([early.status, early.body.code]).toEqual([409, 'approval_invalid']);

		expect((await call(db, 'POST', `/v1/approvals/${approvalId}/approve`)).status).toBe(200);
		const wrongAction = await call(db, 'POST', `/v1/databases/${id}/sessions`, {
			token: AGENT,
			headers: { 'x-approval-id': approvalId },
			body: { role: 'migration' }
		});
		expect([wrongAction.status, wrongAction.body.code]).toEqual([409, 'approval_invalid']);
		const retry = await call(db, 'POST', `/v1/databases/${id}/query`, {
			token: AGENT,
			headers: { 'x-approval-id': approvalId },
			body: { sql, read_only: false }
		});
		expect(retry.status).toBe(200);
		expect(retry.body.command_tag).toMatch(/^UPDATE/);
		const again = await call(db, 'POST', `/v1/databases/${id}/query`, {
			token: AGENT,
			headers: { 'x-approval-id': approvalId },
			body: { sql, read_only: false }
		});
		expect([again.status, again.body.code]).toEqual([409, 'approval_invalid']);
	});

	it('applies approved restores, logins by retry, and refuses human-only endpoints to tokens', async () => {
		const db = demoDb();
		const database = byRef(db, STOREFRONT);
		const time = new Date(Date.now() - 3_600_000).toISOString();
		const held = await call(db, 'POST', `/v1/databases/${database.id}/restore/in-place`, {
			token: AGENT,
			body: { target: { time }, confirm_name: STOREFRONT }
		});
		expect(held.status).toBe(202);
		expect(held.body.resource).toMatchObject({ detail: `restore to ${time}` });
		await call(db, 'POST', `/v1/approvals/${String(held.body.id)}/approve`);
		expect(database.status).toBe('restoring');
		const busy = await call(db, 'POST', `/v1/databases/${database.id}/restore/in-place`, {
			body: { target: { time }, confirm_name: STOREFRONT }
		});
		expect([busy.status, busy.body.code]).toEqual([409, 'database_busy']);

		const login = await call(db, 'POST', `/v1/databases/${byRef(db, CHECKOUT).id}/sessions`, {
			token: AGENT,
			body: { role: 'migration', ttl_s: 3600 }
		});
		expect(login.body.resource).toMatchObject({ detail: 'migration login for 1 h' });

		expect(
			(
				await call(db, 'PATCH', `/v1/databases/${database.id}`, {
					token: AGENT,
					body: { statement_timeout_ms: 5000 }
				})
			).status
		).toBe(403);
		expect(
			(
				await call(db, 'DELETE', `/v1/databases/${database.id}`, {
					token: AGENT,
					body: { confirm_name: STOREFRONT }
				})
			).status
		).toBe(403);
		expect(
			(await call(db, 'POST', `/v1/workspaces/${db.workspaces[0].id}/database`, { token: AGENT }))
				.status
		).toBe(403);
	});

	it('validates restores and deletes with the ref', async () => {
		const db = demoDb();
		const preview = byRef(db, PREVIEW);
		const restore = (body: unknown) =>
			call(db, 'POST', `/v1/databases/${preview.id}/restore/in-place`, { body });
		expect(
			(await restore({ target: { backup: preview.backups[0].name }, confirm_name: 'x' })).body.code
		).toBe('confirmation_mismatch');
		const daily = await restore({
			target: { time: new Date().toISOString() },
			confirm_name: PREVIEW
		});
		expect([daily.status, daily.body.code]).toEqual([422, 'restore_target_out_of_range']);
		expect((await restore({ target: { backup: 'base_x' }, confirm_name: PREVIEW })).body.code).toBe(
			'restore_target_out_of_range'
		);
		const ok = await restore({
			target: { backup: preview.backups[0].name },
			confirm_name: PREVIEW
		});
		expect(ok.body.status).toBe('restoring');

		const checkout = byRef(db, CHECKOUT);
		const wrong = await call(db, 'DELETE', `/v1/databases/${checkout.id}`, {
			body: { confirm_name: 'checkout' }
		});
		expect(wrong.body.code).toBe('confirmation_mismatch');
		const gone = await call(db, 'DELETE', `/v1/databases/${checkout.id}`, {
			body: { confirm_name: CHECKOUT }
		});
		expect(gone.status).toBe(204);
		expect(checkout.status).toBe('deleting');
		const prodVars = db.variables.filter((v) => v.environment_id === checkout.environment_id);
		expect(prodVars.some((v) => v.key === 'DATABASE_URL')).toBe(false);
	});

	it('restores into a new database in a new preview environment, leaving the source alone', async () => {
		const db = demoDb();
		const source = byRef(db, STOREFRONT);
		const environments = db.environments.length;
		const target = { backup: source.backups[0].name };
		const made = await call(db, 'POST', `/v1/databases/${source.id}/restore`, { body: { target } });
		expect(made.status).toBe(201);
		expect(made.body.restored_from).toEqual({ database_id: source.id, ref: source.ref, target });
		const copy = made.body as unknown as Database;
		expect(copy.ref).not.toBe(source.ref);
		const env = db.environments.find((e) => e.id === copy.environment_id)!;
		expect([env.name, env.kind]).toEqual([`restore-${copy.ref.slice(0, 8)}`, 'preview']);
		expect(db.environments.length).toBe(environments + 1);
		expect(source.status).toBe('ready');

		const named = await call(db, 'POST', `/v1/databases/${source.id}/restore`, {
			body: { target, environment_name: env.name }
		});
		expect([named.status, named.body.code]).toEqual([409, 'name_taken']);
		const outside = await call(db, 'POST', `/v1/databases/${source.id}/restore`, {
			body: { target: { backup: 'base_x' } }
		});
		expect(outside.body.code).toBe('restore_target_out_of_range');
	});

	it('reports failing backup retention and the backup storage', async () => {
		const db = demoDb();
		const backup = async (ref: string) =>
			((await call(db, 'GET', `/v1/databases/${byRef(db, ref).id}`)).body as unknown as Database)
				.backup;
		const checkout = await backup(CHECKOUT);
		expect(checkout.healthy).toBe(false);
		expect(checkout.retention_error).toContain('AccessDenied');
		expect(checkout.retention_failed_at).not.toBeNull();
		expect(checkout.storage_bytes).toBeGreaterThan(0);
		expect((await backup(STOREFRONT)).retention_failed_at).toBeNull();
	});

	it('refuses to drop an extension that columns use; installs others', async () => {
		const db = demoDb();
		const id = byRef(db, STOREFRONT).id;
		const drop = await call(db, 'DELETE', `/v1/databases/${id}/extensions/citext`);
		expect([drop.status, drop.body.code]).toEqual([409, 'extension_in_use']);
		const add = await call(db, 'PUT', `/v1/databases/${id}/extensions/vector`);
		expect(add.body).toEqual({ name: 'vector', installed: false, version: null });
		const bad = await call(db, 'PUT', `/v1/databases/${id}/extensions/postgis`);
		expect(bad.body.code).toBe('extension_not_allowed');
		const held = await call(db, 'PUT', `/v1/databases/${id}/extensions/pg_trgm`, { token: AGENT });
		expect(held.body.resource).toMatchObject({ detail: 'install pg_trgm' });
	});

	it('creates temporary logins with a one-time password', async () => {
		const db = demoDb();
		const id = byRef(db, STOREFRONT).id;
		const created = await call(db, 'POST', `/v1/databases/${id}/sessions`, {
			body: { role: 'app', ttl_s: 900 }
		});
		expect(created.status).toBe(201);
		expect(created.body.username).toMatch(new RegExp(`^s_[a-z2-7]{8}\\.${STOREFRONT}$`));
		expect(created.body.password).toMatch(/^[0-9A-Za-z]{43}$/);
		const tooLong = await call(db, 'POST', `/v1/databases/${id}/sessions`, {
			body: { role: 'app', ttl_s: 28_801 }
		});
		expect(tooLong.body.code).toBe('validation_failed');
		const list = await call(db, 'GET', `/v1/databases/${id}/sessions`);
		expect(list.body.data).toHaveLength(2);
		expect(list.body.data![0]).not.toHaveProperty('password');
		const revoked = await call(
			db,
			'DELETE',
			`/v1/databases/${id}/sessions/${String(created.body.id)}`
		);
		expect(revoked.status).toBe(204);
		expect((await call(db, 'GET', `/v1/databases/${id}/sessions`)).body.data).toHaveLength(1);
	});

	it('creates the Workspace DB with managed variables everywhere and access grants', async () => {
		const db = demoDb();
		const ws = db.workspaces[0].id;
		expect((await call(db, 'GET', `/v1/workspaces/${ws}/database`)).status).toBe(404);
		as(db, 'Sari');
		expect((await call(db, 'POST', `/v1/workspaces/${ws}/database`)).status).toBe(403);
		as(db, 'Rani');
		const created = await call(db, 'POST', `/v1/workspaces/${ws}/database`);
		expect(created.status).toBe(201);
		expect(created.body.kind).toBe('workspace');
		expect(db.variables.filter((v) => v.key === 'WORKSPACE_DATABASE_URL')).toHaveLength(
			db.environments.length
		);
		const database = db.databases.find((d) => d.kind === 'workspace')!;
		run(db, Date.now(), TIMING.provision + 250);
		const schema = await call(db, 'GET', `/v1/databases/${database.id}/schema`);
		const schemas = schema.body.schemas as { name: string; locked: boolean }[];
		expect(schemas.filter((s) => s.locked).map((s) => s.name)).toEqual([
			'auth',
			'billing',
			'ledger',
			'_platform'
		]);
		const project = db.projects.find((p) => p.name === 'Search')!;
		const grant = await call(db, 'PUT', `/v1/workspaces/${ws}/database/access/${project.id}`, {
			body: { grants: [{ table: 'exchange_rates', privileges: ['select'] }] }
		});
		expect(grant.body).toMatchObject({
			project_name: 'Search',
			grants: [{ schema: 'shared', table: 'exchange_rates', privileges: ['select'] }]
		});
		expect(grant.body.role).toMatch(/^project_[a-z0-9]{14}$/);
		const bad = await call(db, 'PUT', `/v1/workspaces/${ws}/database/access/${project.id}`, {
			body: { grants: [{ table: 'nope', privileges: ['select'] }] }
		});
		expect(bad.body.code).toBe('validation_failed');
		// The Workspace DB counts as production: a token's write query is refused, reads are fine.
		const token = await call(db, 'POST', `/v1/databases/${database.id}/query`, {
			token: AGENT,
			body: { sql: 'select * from shared.countries' }
		});
		expect(token.body.row_count).toBe(16);
		const write = await call(db, 'POST', `/v1/databases/${database.id}/query`, {
			token: AGENT,
			body: { sql: 'delete from shared.countries', read_only: false }
		});
		expect(write.status).toBe(403);
	});

	it('names the project of each Workspace DB user and reveals a password only on request', async () => {
		const db = demoDb();
		const ws = db.workspaces[0].id;
		as(db, 'Rani');
		const created = await call(db, 'POST', `/v1/workspaces/${ws}/database`);
		const id = String(created.body.id);
		run(db, Date.now(), TIMING.provision + 250);
		const got = await call(db, 'GET', `/v1/databases/${id}`);
		const connection = got.body.connection as {
			users: Record<string, string>;
			user_projects: Record<string, { project_id: string; project_name: string }>;
		};
		const [role, project] = Object.entries(connection.user_projects)[0];
		expect(connection.users[role]).toBeDefined();
		expect(JSON.stringify(got.body)).not.toMatch(/password/i);

		const revealed = await call(db, 'POST', `/v1/databases/${id}/connection/reveal`, {
			body: { project_id: project.project_id }
		});
		expect(revealed.status).toBe(200);
		const { user, password, url } = revealed.body as unknown as Record<string, string>;
		expect(user).toBe(connection.users[role]);
		expect(url).toBe(`postgres://${user}:${password}@db.oxarium.internal:5432/main`);
		const audited = db.audit.find((e) => e.action === 'database.credentials_revealed');
		expect(audited?.metadata).toMatchObject({ role, project_id: project.project_id });
		expect(JSON.stringify(audited)).not.toContain(password);

		const unknown = await call(db, 'POST', `/v1/databases/${id}/connection/reveal`, {
			body: { role: 'nobody' }
		});
		expect(unknown.status).toBe(422);
		as(db, 'Sari');
		const developer = await call(db, 'POST', `/v1/databases/${id}/connection/reveal`, {
			body: { role }
		});
		expect(developer.status).toBe(403);
	});

	it('lets an operator of a self-hosted server give a database more memory, if it fits', async () => {
		const db = demoDb();
		const database = byRef(db, STOREFRONT);
		const operator = db.accounts.find((a) => db.operators.some((o) => o.account_id === a.id))!;
		as(db, operator.name.split(' ')[0]);
		const patch = (memory_bytes: number) =>
			call(db, 'PATCH', `/v1/databases/${database.id}`, { body: { memory_bytes } });

		expect((await patch(512 * 2 ** 20)).status).toBe(200);
		expect(database.memory_bytes).toBe(512 * 2 ** 20);
		expect(db.audit.find((e) => e.action === 'database.updated')?.metadata).toMatchObject({
			memory_bytes: { to: 512 * 2 ** 20 }
		});

		// The node's capacity object may be shared with other demo databases: put it back.
		const node = db.nodes.find((n) => n.id === database.instance?.node_id)!;
		const capacity = node.capacity;
		node.capacity = { ...capacity, memory_bytes: 2 ** 30 };
		const full = await patch(32 * 2 ** 30);
		node.capacity = capacity;
		expect([full.status, JSON.stringify(full.body)]).toEqual([
			422,
			expect.stringContaining('does_not_fit')
		]);
		expect(full.body.detail).toMatch(/no room for \d+ MiB more/);
		expect(database.memory_bytes).toBe(512 * 2 ** 20);

		db.operators = [];
		expect((await patch(256 * 2 ** 20)).status).toBe(403);
	});

	it('lets an operator of a self-hosted server set a database to sleep, or never', async () => {
		const db = demoDb();
		const database = byRef(db, STOREFRONT);
		const operator = db.accounts.find((a) => db.operators.some((o) => o.account_id === a.id))!;
		as(db, operator.name.split(' ')[0]);
		const patch = (sleep_after_s: unknown) =>
			call(db, 'PATCH', `/v1/databases/${database.id}`, { body: { sleep_after_s } });

		expect((await patch(null)).body).toMatchObject({ sleep_after_s: null });
		expect((await patch(86_400)).body).toMatchObject({ sleep_after_s: 86_400 });
		for (const wrong of [59, 86_401, 90.5]) {
			const refused = await patch(wrong);
			expect([refused.status, JSON.stringify(refused.body)]).toEqual([
				422,
				expect.stringContaining('out_of_range')
			]);
		}
		expect(database.sleep_after_s).toBe(86_400);
		// No quota on a self-hosted server: the database shows its server's disk.
		const node = db.nodes.find((n) => n.id === database.instance?.node_id)!;
		const shown = await call(db, 'GET', `/v1/databases/${database.id}`);
		expect(shown.body.quota_bytes).toBe(node.capacity.disk_bytes);

		db.operators = [];
		expect((await patch(3600)).status).toBe(403);
	});

	it('lets operators list, re-tier and move databases', async () => {
		const db = demoDb();
		const list = await call(db, 'GET', '/v1/admin/databases?tier=free');
		expect(list.body.data).toHaveLength(3);
		expect(list.body.next_cursor).toBeNull();
		const checkout = byRef(db, CHECKOUT);
		const same = await call(db, 'POST', `/v1/admin/databases/${checkout.id}/move`, {
			body: { node_id: checkout.instance!.node_id, force: false }
		});
		expect(same.body.code).toBe('conflict');
		const paid = db.nodes.find((n) => n.hostname === 'db-paid-1')!;
		const mismatch = await call(db, 'POST', `/v1/admin/databases/${checkout.id}/move`, {
			body: { node_id: paid.id }
		});
		expect(mismatch.body.code).toBe('conflict');
		const free2 = db.nodes.find((n) => n.hostname === 'db-free-2')!;
		const moved = await call(db, 'POST', `/v1/admin/databases/${checkout.id}/move`, {
			body: { node_id: free2.id }
		});
		expect(moved.body.status).toBe('moving');
		const preview = byRef(db, PREVIEW);
		const tier = await call(db, 'PATCH', `/v1/admin/databases/${preview.id}`, {
			body: { tier: 'paid' }
		});
		expect(tier.body).toMatchObject({ tier: 'paid', status: 'moving', sleep_after_s: null });
		expect(db.audit.find((e) => e.action === 'database.tier_changed')?.workspace_id).toBeNull();

		// A database on a silent server moves only when forced.
		const storefront = byRef(db, STOREFRONT);
		const node = db.nodes.find((n) => n.id === storefront.instance!.node_id)!;
		node.alive = false;
		node.last_report_at = new Date(Date.now() - 3 * 60_000).toISOString();
		const refused = await call(db, 'POST', `/v1/admin/databases/${storefront.id}/move`, {
			body: { node_id: null }
		});
		expect(refused.status).toBe(409);
		expect(storefront.status).toBe('failed');

		as(db, 'Sari');
		expect((await call(db, 'GET', '/v1/admin/databases')).status).toBe(404);
	});

	it('serves metrics aligned with their times, with limits, states and annotations', async () => {
		// A fixed clock: the demo's sleeps and wakes follow the time of day.
		vi.useFakeTimers({ toFake: ['Date'] });
		vi.setSystemTime(new Date('2026-12-23T10:00:00Z'));
		onTestFinished(() => {
			vi.useRealTimers();
		});
		const db = demoDb();
		const storefront = byRef(db, STOREFRONT);
		expect((await call(db, 'GET', `/v1/databases/${storefront.id}/metrics?range=2h`)).status).toBe(
			422
		);
		const week = (await call(db, 'GET', `/v1/databases/${storefront.id}/metrics?range=7d`))
			.body as Body & DatabaseMetrics;
		expect(week.step_s).toBe(3600);
		expect(week.at).toHaveLength(168);
		for (const series of [week.cpu_millis, week.memory_bytes, week.size_bytes])
			expect(series).toHaveLength(168);
		expect(week.limits.memory_bytes).toBe(storefront.memory_bytes);
		expect(week.annotations?.some((a) => a.kind === 'oom')).toBe(true);
		// Memory runs up against the limit just before the recorded OOM kill.
		expect(Math.max(...week.memory_bytes.map((v) => v ?? 0))).toBeGreaterThan(
			0.9 * storefront.memory_bytes
		);

		const sleeper = db.databases.find((d) => d.sleep_after_s !== null && d.status === 'ready')!;
		const day = (await call(db, 'GET', `/v1/databases/${sleeper.id}/metrics?range=24h`))
			.body as Body & DatabaseMetrics;
		expect(day.at).toHaveLength(144);
		expect(day.states.some((s) => s.state === 'asleep')).toBe(true);
		expect(day.cpu_millis.some((v) => v === null)).toBe(true);
		expect(day.wake_p95_ms.some((v) => v !== null)).toBe(true);
	});

	it('keeps a maintenance window, plans work in it and lists what changed', async () => {
		const db = demoDb();
		const id = byRef(db, CHECKOUT).id;
		const patch = (window: unknown) =>
			call(db, 'PATCH', `/v1/databases/${id}`, { body: { maintenance_window: window } });
		expect((await patch({ weekday: 'sunday', hour: 2 })).status).toBe(422);
		expect((await patch({ weekday: 'sun', hour: 24 })).status).toBe(422);
		expect((await patch({ weekday: 'sun', hour: 2, minute: 0 })).status).toBe(422);
		const set = await patch({ weekday: 'sun', hour: 2 });
		expect(set.body.maintenance_window).toEqual({ weekday: 'sun', hour: 2 });

		const plan = (body: unknown) =>
			call(db, 'POST', `/v1/admin/databases/${id}/maintenance`, { body });
		expect((await plan({ kind: 'restart', urgent: true })).status).toBe(422);
		const planned = await plan({ kind: 'restart' });
		expect(planned.status).toBe(200);
		const work = planned.body.maintenance as { starts_at: string; started: boolean };
		const start = new Date(work.starts_at);
		expect([start.getUTCDay(), start.getUTCHours(), start.getUTCMinutes()]).toEqual([0, 2, 0]);
		expect(start.getTime() - Date.now()).toBeGreaterThan(9 * 60_000);
		expect(work.started).toBe(false);
		expect((await plan({ kind: 'restart' })).status).toBe(409);

		const canceled = await call(db, 'DELETE', `/v1/admin/databases/${id}/maintenance`);
		expect(canceled.body.maintenance).toBeNull();
		expect((await call(db, 'DELETE', `/v1/admin/databases/${id}/maintenance`)).status).toBe(409);

		const changes = await call(db, 'GET', `/v1/databases/${id}/annotations?range=24h`);
		const settings = changes.body.data?.find((a) => a.kind === 'settings');
		expect(settings?.detail).toMatchObject({
			maintenance_window: { from: null, to: { weekday: 'sun', hour: 2 } }
		});
		expect((await call(db, 'GET', `/v1/databases/${id}/annotations?range=1y`)).status).toBe(422);
	});
});
