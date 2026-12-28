// The installation's own backup and its storage settings (self-host.md "The platform's own
// backup, and a lost server", "Settings after install"): operators of a self-hosted server only.
//
// `sessionStorage['oxarium-mock-backup']` picks what the server went through, for tests and the
// review pictures: `key` (a new key nobody confirmed), `late`, `none`, `off`, `server` (backups on
// the server's own disk, whose key nobody confirmed), `superseded` or `recovered`. Without it the
// backup runs and the key was confirmed days ago: nothing to ask; a server that was just installed
// (`?mock=installed`) is `server`.
import type { InstanceBackup } from '#lib/features/instance/backups.js';
import { isCloud } from './cloud';
import {
	audit,
	DAY,
	empty,
	fail,
	json,
	now,
	requireOperator,
	validate,
	type Ctx,
	type Handler
} from './context';
import { uuid, type MockDb } from './db';
import { instanceSignIn } from './pillars';
import { endSandboxes } from './sandboxes';

export type MockStorage = {
	endpoint: string;
	region: string;
	bucket: string;
	prefix: string;
	force_path_style: boolean;
	access_key_id: string;
};
export type MockInstallation = {
	scenario: string;
	key_id: string | null;
	confirmed: { key_id: string; at: string; by: string } | null;
	storage: MockStorage | null;
	/** Without a bucket: the server keeps the backups on its own disk. */
	on_server: boolean;
	storage_updated: { at: string; by: string } | null;
	/** A bucket set on a server that had none: when its first backup ends (ms), naming the key. */
	first_backup?: number;
};

const SCENARIOS = ['key', 'late', 'none', 'off', 'server', 'superseded', 'recovered'] as const;
const MIN = 60_000;
const HOUR = 60 * MIN;
const OLD_KEY = 'a3f09c4d1e7b2c58';
const NEW_KEY = 'c41e9b07d2a6f385';

const scenarioNow = () => {
	const flag =
		typeof sessionStorage === 'undefined' ? null : sessionStorage.getItem('oxarium-mock-backup');
	return SCENARIOS.find((s) => s === flag);
};

const STORAGE: MockStorage = {
	endpoint: 'https://s3.example.com',
	region: 'auto',
	bucket: 'oxarium-backups',
	prefix: 'platform/',
	force_path_style: true,
	access_key_id: 'oxarium-backups-key'
};

/** The installation's state, made on first use; a new scenario starts it again. */
export function instanceOf(db: MockDb): MockInstallation {
	const scenario = scenarioNow() ?? (db.installed ? 'server' : 'ok');
	const current = db.installation;
	if (current && current.scenario === scenario) return current;
	const quiet = scenario === 'ok';
	const bucket = scenario !== 'off' && scenario !== 'server';
	const fresh: MockInstallation = {
		scenario,
		key_id: scenario === 'off' || scenario === 'none' ? null : quiet ? OLD_KEY : NEW_KEY,
		confirmed: quiet
			? {
					key_id: OLD_KEY,
					at: new Date(Date.now() - 4 * DAY).toISOString(),
					by: 'rani@example.com'
				}
			: null,
		storage: bucket ? { ...STORAGE } : null,
		on_server: scenario === 'server',
		storage_updated: bucket
			? { at: new Date(Date.now() - 40 * DAY).toISOString(), by: 'rani@example.com' }
			: null
	};
	db.installation = fresh;
	return fresh;
}

const iso = (ago: number) => new Date(Date.now() - ago).toISOString();
const object = (at: number) =>
	`platform/${new Date(Date.now() - at).toISOString().slice(0, 16).replace(/:/g, '-')}Z.oxb`;

/** Every ten minutes one attempt, newest first; `failed` says which ones went wrong. */
function attempts(
	from: number,
	count: number,
	failed: (i: number) => string | null
): InstanceBackup[] {
	return Array.from({ length: count }, (_, i) => {
		const ago = from + i * 10 * MIN;
		const error = failed(i);
		const took = (38 + ((i * 7) % 15)) * 1000;
		return {
			id: uuid(Date.now() - ago),
			trigger: 'timer',
			started_at: iso(ago),
			finished_at: iso(ago - took),
			object: error ? null : object(ago),
			bytes: error ? null : 48_200_000 + ((i * 7919) % 900_000),
			error
		};
	});
}

const UPLOAD = 'The bucket refused the upload: 403 AccessDenied.';
const UNREACHABLE = 'The storage endpoint did not answer within 30 s.';

/**
 * A bucket set later: the state is `none` until the first platform backup (a server makes it within
 * ten minutes; the mock after FIRST_BACKUP), which stores the key's id. From then on it is `ok`, and
 * the console asks whether the key is kept safe.
 */
const FIRST_BACKUP = 8_000;
const firstBackupDone = (inst: MockInstallation, now = Date.now()) => {
	if (inst.first_backup === undefined || now < inst.first_backup) return false;
	if (inst.key_id === null) {
		inst.key_id = NEW_KEY;
		inst.confirmed = null;
	}
	return true;
};

export function backupsView(db: MockDb) {
	const inst = instanceOf(db);
	const scenario = inst.scenario;
	const first = firstBackupDone(inst);
	let data: InstanceBackup[] = [];
	if (['ok', 'key', 'server', 'recovered'].includes(scenario))
		// One failure among the newest shows how an error reads; right after the install there was one
		// attempt.
		data = attempts(4 * MIN, db.installed ? 1 : 50, (i) => (i === 6 ? UNREACHABLE : null));
	else if (scenario === 'late')
		// Nothing good for 26 hours: every attempt since then failed.
		data = attempts(6 * MIN, 50, () => UPLOAD);
	else if (scenario === 'superseded')
		// The other server took over two hours ago: no attempts since.
		data = attempts(2 * HOUR + 3 * MIN, 50, () => null);
	else if (scenario === 'off' && first && inst.first_backup)
		data = [
			{
				id: uuid(inst.first_backup),
				trigger: 'timer',
				started_at: new Date(inst.first_backup - 41_000).toISOString(),
				finished_at: new Date(inst.first_backup).toISOString(),
				object: object(Date.now() - inst.first_backup),
				bytes: 48_200_000,
				error: null
			}
		];
	else if (scenario === 'none' && inst.storage)
		data = [
			{
				id: uuid(),
				trigger: 'now',
				started_at: iso(40_000),
				finished_at: null,
				object: null,
				bytes: null,
				error: null
			}
		];
	const good = data.find((b) => b.object !== null) ?? null;
	const lastGood: InstanceBackup | null =
		scenario === 'late'
			? {
					id: uuid(Date.now() - 26 * HOUR),
					trigger: 'timer',
					started_at: iso(26 * HOUR),
					finished_at: iso(26 * HOUR - 41_000),
					object: object(26 * HOUR),
					bytes: 48_190_000,
					error: null
				}
			: good;
	const state =
		scenario === 'superseded'
			? 'superseded'
			: !inst.storage && !inst.on_server
				? 'off'
				: scenario === 'late'
					? 'late'
					: lastGood
						? 'ok'
						: 'none';
	const confirmed = inst.confirmed?.key_id === inst.key_id ? inst.confirmed : null;
	return {
		state,
		last_good: lastGood,
		recovery_key: {
			id: inst.key_id,
			confirmed_at: confirmed?.at ?? null,
			confirmed_by: confirmed?.by ?? null
		},
		recovered:
			scenario === 'recovered' ? { at: iso(3 * DAY), backup_at: iso(3 * DAY + 2 * HOUR) } : null,
		superseded: scenario === 'superseded' ? { since: iso(2 * HOUR) } : null,
		data
	};
}

/** A self-hosted server's operators only; the hosted edition has none of this (404). */
function operatorHere(ctx: Ctx) {
	const account = requireOperator(ctx);
	if (isCloud(ctx.db) || ctx.db.hosted) fail(404, 'not_found');
	return account;
}

const ON_SERVER = { endpoint: 'http://10.96.0.1:3900', bucket: 'oxarium-backups', pitr_days: 3 };

function storageView(inst: MockInstallation) {
	return {
		group: 'storage',
		source: inst.storage ? 'api' : inst.on_server ? 'server' : 'unset',
		applied: true,
		values: inst.storage ?? (inst.on_server ? ON_SERVER : {}),
		secrets: { secret_access_key: inst.storage ? 'set' : 'unset' },
		updated_at: inst.storage_updated?.at ?? null,
		updated_by: inst.storage_updated?.by ?? null
	};
}

const sandboxesView = (db: MockDb) => ({
	group: 'sandboxes',
	source: db.sandboxes_mb === undefined ? 'unset' : 'api',
	applied: true,
	values: { memory_mb: db.sandboxes_mb ?? null },
	secrets: {}
});

export const instanceRoutes: [method: string, pattern: string, handler: Handler][] = [
	[
		'GET',
		'/v1/instance/settings/sandboxes',
		(ctx) => {
			operatorHere(ctx);
			return json(200, sandboxesView(ctx.db));
		}
	],
	[
		'PUT',
		'/v1/instance/settings/sandboxes',
		(ctx) => {
			operatorHere(ctx);
			const memory = (ctx.body.memory_mb ?? null) as number | null;
			validate([['memory_mb', memory === null || memory === 0 || memory >= 128, 'out_of_range']]);
			ctx.db.sandboxes_mb = memory;
			// Without any, those that are there end as well.
			if (memory === 0)
				for (const project of ctx.db.projects) endSandboxes(ctx.db, project.id, 'off');
			audit(ctx, null, 'instance.settings_changed', null, { metadata: { group: 'sandboxes' } });
			return json(200, { ...sandboxesView(ctx.db), restart: true });
		}
	],
	[
		'GET',
		'/v1/instance/backups',
		(ctx) => {
			operatorHere(ctx);
			return json(200, backupsView(ctx.db));
		}
	],
	[
		'POST',
		'/v1/instance/backups/recovery-key/confirm',
		(ctx) => {
			const account = operatorHere(ctx);
			const inst = instanceOf(ctx.db);
			const keyId = typeof ctx.body.key_id === 'string' ? ctx.body.key_id : '';
			validate([['key_id', /^[0-9a-f]{16}$/.test(keyId), 'invalid_format']]);
			// Another key is in use now: the operator confirmed one that is gone.
			if (keyId !== inst.key_id) fail(409, 'conflict');
			inst.confirmed = { key_id: keyId, at: now(), by: account.email };
			audit(ctx, null, 'platform.recovery_key_confirmed', null, { metadata: { key_id: keyId } });
			return empty();
		}
	],
	[
		'GET',
		'/v1/instance/sign-in',
		(ctx) => {
			operatorHere(ctx);
			return json(200, instanceSignIn(ctx.db));
		}
	],
	[
		'GET',
		'/v1/instance/settings/storage',
		(ctx) => {
			operatorHere(ctx);
			return json(200, storageView(instanceOf(ctx.db)));
		}
	],
	[
		'PUT',
		'/v1/instance/settings/storage',
		(ctx) => {
			const account = operatorHere(ctx);
			const inst = instanceOf(ctx.db);
			const body = ctx.body;
			const text = (key: string) => (typeof body[key] === 'string' ? body[key].trim() : '');
			validate([
				['endpoint', /^https?:\/\/\S+$/.test(text('endpoint')), 'invalid_format'],
				['region', text('region').length > 0, 'required'],
				['bucket', /^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/.test(text('bucket')), 'invalid_format'],
				['access_key_id', text('access_key_id').length > 0, 'required'],
				[
					'secret_access_key',
					Boolean(inst.storage) || text('secret_access_key').length > 0,
					'required'
				]
			]);
			// A plain http:// bucket only in the server's own network (self-host.md), then the live
			// check: a bucket named "missing" cannot be written to.
			const plain = /^http:\/\/([^/:]+)/i.exec(text('endpoint'))?.[1];
			if (plain && !/^(localhost|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(plain))
				fail(422, 'validation_failed', [{ field: 'endpoint', code: 'https_required' }]);
			if (text('bucket') === 'missing') fail(422, 'connection_check_failed');
			inst.storage = {
				endpoint: text('endpoint'),
				region: text('region'),
				bucket: text('bucket'),
				prefix: text('prefix'),
				force_path_style: body.force_path_style === true,
				access_key_id: text('access_key_id')
			};
			inst.storage_updated = { at: now(), by: account.email };
			if (inst.key_id === null && inst.first_backup === undefined) {
				// The first platform backup comes later (FIRST_BACKUP); every database begins in the
				// bucket with a base backup.
				inst.first_backup = Date.now() + FIRST_BACKUP;
				for (const database of ctx.db.databases)
					if (database.status === 'ready' || database.status === 'sleeping')
						database.backup_due ??= Date.now();
			}
			audit(ctx, null, 'instance.settings_changed', null, { metadata: { group: 'storage' } });
			return json(200, { ...storageView(inst), restart: true });
		}
	]
];
