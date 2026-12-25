import type { InstanceSignIn } from '#lib/features/instance/sign-in.js';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { demoDb, type MockDb } from './db';
import { handle } from './handlers';

type Body = Record<string, unknown>;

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

/** What the server went through: `sessionStorage['oxarium-mock-backup']`. */
function scenario(name: string | null) {
	vi.stubGlobal('sessionStorage', {
		getItem: (key: string) => (key === 'oxarium-mock-backup' ? name : null),
		setItem: () => {},
		removeItem: () => {}
	});
}

afterEach(() => vi.unstubAllGlobals());

type Backups = {
	state: string;
	last_good: { started_at: string } | null;
	recovery_key: { id: string | null; confirmed_at: string | null; confirmed_by: string | null };
	recovered: unknown;
	superseded: unknown;
	data: { object: string | null; error: string | null; finished_at: string | null }[];
};
const backups = async (db: MockDb) =>
	(await call(db, 'GET', '/v1/instance/backups')).body as unknown as Backups;

describe('mock installation backup', () => {
	it('runs and asks nothing by default: a key confirmed days ago', async () => {
		scenario(null);
		const seen = await backups(demoDb());
		expect(seen.state).toBe('ok');
		expect(seen.recovery_key.confirmed_by).toBe('rani@example.com');
		expect(seen.data).toHaveLength(50);
		// One failure among the newest, with its reason.
		expect(seen.data.filter((b) => b.error !== null)).toHaveLength(1);
		expect(seen.data.every((b) => (b.error === null) === (b.object !== null))).toBe(true);
	});

	it('answers each state of the contract', async () => {
		for (const [name, state] of [
			['late', 'late'],
			['none', 'none'],
			['off', 'off'],
			['superseded', 'superseded'],
			['recovered', 'ok'],
			['key', 'ok']
		] as const) {
			scenario(name);
			const seen = await backups(demoDb());
			expect(seen.state, name).toBe(state);
			expect(seen.superseded !== null, name).toBe(name === 'superseded');
			expect(seen.recovered !== null, name).toBe(name === 'recovered');
		}
		scenario('late');
		const late = await backups(demoDb());
		expect(Date.now() - Date.parse(late.last_good!.started_at)).toBeGreaterThan(24 * 3600_000);
		scenario('off');
		const off = await backups(demoDb());
		expect(off.recovery_key.id).toBeNull();
		expect(off.data).toEqual([]);
	});

	it('confirms the key once, names who, and refuses a key that is not in use', async () => {
		scenario('key');
		const db = demoDb();
		const before = await backups(db);
		expect(before.recovery_key.confirmed_at).toBeNull();
		const path = '/v1/instance/backups/recovery-key/confirm';
		expect((await call(db, 'POST', path, { key_id: 'nope' })).status).toBe(422);
		expect((await call(db, 'POST', path, { key_id: '0000000000000000' })).status).toBe(409);
		expect((await call(db, 'POST', path, { key_id: before.recovery_key.id })).status).toBe(204);
		const after = await backups(db);
		expect(after.recovery_key.confirmed_by).toBe('rani@example.com');
		expect(db.audit[0]?.action).toBe('platform.recovery_key_confirmed');
	});

	it('leads from off to none once a bucket is stored, after the live check', async () => {
		scenario('off');
		const db = demoDb();
		const path = '/v1/instance/settings/storage';
		expect(((await call(db, 'GET', path)).body as { source: string }).source).toBe('unset');
		const values = {
			endpoint: 'https://s3.example.com',
			region: 'auto',
			bucket: 'missing',
			access_key_id: 'oxarium-backups-key',
			secret_access_key: 'secret'
		};
		expect((await call(db, 'PUT', path, values)).body.code).toBe('connection_check_failed');
		const saved = await call(db, 'PUT', path, { ...values, bucket: 'oxarium-backups' });
		expect(saved.status).toBe(200);
		expect(saved.body.restart).toBe(true);
		const before = await backups(db);
		expect(before.state).toBe('none');
		expect(before.recovery_key.id).toBeNull();
		// The first platform backup (a server's within ten minutes) names the key: then asked.
		vi.useFakeTimers({ toFake: ['Date'] });
		try {
			vi.setSystemTime(Date.now() + 60_000);
			const after = await backups(db);
			expect(after.state).toBe('ok');
			expect(after.recovery_key.id).not.toBeNull();
			expect(after.recovery_key.confirmed_at).toBeNull();
		} finally {
			vi.useRealTimers();
		}
	});

	it('keeps the backups on the server until a bucket is stored', async () => {
		scenario('server');
		const db = demoDb();
		const path = '/v1/instance/settings/storage';
		const before = (await call(db, 'GET', path)).body;
		expect(before.source).toBe('server');
		expect(before.values).toMatchObject({ pitr_days: 3 });
		const kept = await backups(db);
		expect(kept.state).toBe('ok');
		// The key is there, and nobody was asked about it.
		expect(kept.recovery_key.id).not.toBeNull();
		expect(kept.recovery_key.confirmed_at).toBeNull();
		const values = {
			endpoint: 'https://s3.example.com',
			region: 'auto',
			bucket: 'oxarium-backups',
			access_key_id: 'oxarium-backups-key'
		};
		// The server's own key is nobody's: the bucket needs one.
		expect((await call(db, 'PUT', path, values)).status).toBe(422);
		const saved = await call(db, 'PUT', path, { ...values, secret_access_key: 'secret' });
		expect(saved.body.source).toBe('api');
		expect((await backups(db)).state).toBe('ok');
	});

	it('is how a server installed with only Enter starts, unless a test says otherwise', async () => {
		scenario(null);
		const path = '/v1/instance/settings/storage';
		const db = { ...demoDb(), installed: true as const };
		expect((await call(db, 'GET', path)).body.source).toBe('server');
		expect((await backups(db)).data).toHaveLength(1);
		scenario('off');
		expect((await call(db, 'GET', path)).body.source).toBe('unset');
	});

	it('is not there on the hosted edition', async () => {
		scenario(null);
		const db = { ...demoDb(), hosted: true as const };
		expect((await call(db, 'GET', '/v1/instance/backups')).status).toBe(404);
	});
});

describe('mock sign-in of the installation', () => {
	const flag = (state: string | null) =>
		vi.stubGlobal('sessionStorage', {
			getItem: (key: string) => (key === 'oxarium-mock-signin-state' ? state : null),
			setItem: () => {},
			removeItem: () => {}
		});
	const signIn = async () =>
		(await call(demoDb(), 'GET', '/v1/instance/sign-in')).body as unknown as InstanceSignIn;

	it('names the workspaces whose end users cannot sign in, and nobody otherwise', async () => {
		flag(null);
		const fine = await signIn();
		expect(fine.workspaces).toBeGreaterThan(0);
		expect(fine.unavailable).toEqual([]);
		// Getting ready is not an outage.
		flag('preparing:creating_database');
		expect((await signIn()).unavailable).toEqual([]);
		flag('away:router');
		const away = await signIn();
		expect(away.unavailable).toHaveLength(away.workspaces);
		expect(away.unavailable[0].reason).toBe('router');
		expect(Date.now() - Date.parse(away.unavailable[0].since)).toBeGreaterThan(5 * 60_000);
	});
});
