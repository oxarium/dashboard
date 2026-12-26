// Managed databases in the mock (development only): placement on database servers, a simulated
// lifecycle driven lazily by the clock (like ./fleet), managed variables and the contract's views.
//
// Timings (TIMING): provisioning → ready 2 s; restoring → ready 3 s; moving → ready 3 s;
// deleting → gone 1.5 s; "backup now" finishes after 2 s; extensions install or drop in 2 s.
// A free database with no client connections sleeps after 90 s without a query, schema read or
// login (the API still says `sleep_after_s: 3600`); override the 90 s with
// sessionStorage['oxarium-mock-db-sleep-s']. Its next query or schema read wakes it (+400 ms).
import type {
	Actor,
	DatabaseTier,
	ExtensionName,
	InstanceState,
	Pool,
	RestoreTarget
} from '#lib/api/types.js';
import { EXTENSIONS } from '#lib/features/databases/constants.js';
import { catalogFor } from './catalog';
import { catalogWith } from './data-api';
import {
	uuid,
	type MockAudit,
	type MockDatabase,
	type MockDb,
	type MockDbInstance,
	type MockNode,
	type MockProject,
	type SampleCatalogName
} from './db';
import { isCloud } from './cloud';
import { fitsOn, freeAddress, nodeHealth } from './fleet';
import { instanceOf } from './instance';

const MIB = 1024 * 1024;
const GIB = 1024 * MIB;
const HOUR = 3_600_000;
const iso = (ms: number) => new Date(ms).toISOString();

export const SYSTEM_ACTOR: Actor = { type: 'system', id: null, name: 'System' };

export const TIMING = {
	provision: 2_000,
	restore: 3_000,
	move: 3_000,
	delete: 1_500,
	backup: 2_000,
	extension: 2_000,
	/** Added to `duration_ms` of the query that woke a sleeping database. */
	wake: 400,
	/** Simulated idle time before a free database sleeps. */
	sleep: 90_000
};

/** Idle time before a free database sleeps in the simulation (ms). */
export function sleepAfterMs(): number {
	const override =
		typeof sessionStorage === 'undefined'
			? null
			: Number(sessionStorage.getItem('oxarium-mock-db-sleep-s') ?? '');
	return override && override > 0 ? override * 1000 : TIMING.sleep;
}

export const TIERS: Record<
	DatabaseTier,
	{
		pool: Pool;
		cpu_millis: number;
		memory_bytes: number;
		quota_bytes: number;
		sleep_after_s: number | null;
		mode: 'daily' | 'pitr';
	}
> = {
	free: {
		pool: 'db-free',
		cpu_millis: 250,
		memory_bytes: 256 * MIB,
		quota_bytes: GIB,
		sleep_after_s: 3600,
		mode: 'daily'
	},
	paid: {
		pool: 'db-paid',
		cpu_millis: 1_000,
		memory_bytes: GIB,
		quota_bytes: 10 * GIB,
		sleep_after_s: null,
		mode: 'pitr'
	}
};

export const EXTENSION_VERSIONS: Record<ExtensionName, string> = {
	vector: '0.8.1',
	pg_stat_statements: '1.11',
	pgcrypto: '1.3',
	citext: '1.6',
	pg_trgm: '1.6'
};

/** The database can run SQL and logins (a sleeping one wakes on the first). */
export const SERVING = ['ready', 'sleeping'] as const;
/** Another restore, move or delete must wait. */
export const BUSY = ['provisioning', 'restoring', 'moving', 'deleting'] as const;

// ------------------------------------------------------------------ names and secrets

const LOWER = 'abcdefghijklmnopqrstuvwxyz';
const BASE62 = `0123456789${LOWER}ABCDEFGHIJKLMNOPQRSTUVWXYZ`;
const BASE32 = `${LOWER}234567`;

function randomFrom(alphabet: string, length: number): string {
	return Array.from(
		crypto.getRandomValues(new Uint8Array(length)),
		(b) => alphabet[b % alphabet.length]
	).join('');
}

/** Immutable database ref: 14 characters [a-z0-9], starting with a letter. */
export function newRef(db: MockDb): string {
	let ref: string;
	do ref = randomFrom(LOWER, 1) + randomFrom(`${LOWER}0123456789`, 13);
	while (db.databases.some((d) => d.ref === ref));
	return ref;
}

/** 32 random bytes as base62: 43 characters. */
export const newPassword = () => randomFrom(BASE62, 43);

/** Temporary login: `s_` + 8 lowercase base32 characters. */
export const newLogin = () => `s_${randomFrom(BASE32, 8)}`;

/** A project's role in the Workspace DB: `project_<14 characters>`, stable per project. */
export function projectRole(project: Pick<MockProject, 'id'>): string {
	return `project_p${project.id.replace(/-/g, '').slice(-13)}`;
}

// ------------------------------------------------------------------ lookups

export function environmentOf(db: MockDb, database: MockDatabase) {
	return database.environment_id
		? (db.environments.find((e) => e.id === database.environment_id) ?? null)
		: null;
}

export function projectOf(db: MockDb, database: MockDatabase) {
	return database.project_id
		? (db.projects.find((p) => p.id === database.project_id) ?? null)
		: null;
}

/** Production rules apply to production environments and to the Workspace DB. */
export function isProduction(db: MockDb, database: MockDatabase): boolean {
	return database.kind !== 'project' || environmentOf(db, database)?.kind === 'production';
}

/** Whether the server under the database's instance is gone or silent. */
export function onDownNode(db: MockDb, database: MockDatabase, now = Date.now()): boolean {
	if (!database.instance) return false;
	const node = db.nodes.find((n) => n.id === database.instance!.node_id);
	return !node || node.status === 'removed' || nodeHealth(node, now) === 'down';
}

/** Servers that can take this database now: its tier's pool (or `system`), ready and healthy, with room. */
export function candidateNodes(
	db: MockDb,
	database: MockDatabase,
	now = Date.now(),
	tier: DatabaseTier = database.tier
): MockNode[] {
	const pool = TIERS[tier].pool;
	const ratio = (n: MockNode) => {
		const used = db.databases
			.filter((d) => d.instance?.node_id === n.id || d.next?.node_id === n.id)
			.reduce((sum, d) => sum + d.memory_bytes, 0);
		return used / n.capacity.memory_bytes;
	};
	return db.nodes
		.filter(
			(n) =>
				(n.pool === pool || n.pool === 'system') &&
				n.status === 'ready' &&
				nodeHealth(n, now) === 'healthy' &&
				fitsOn(db, n, database.cpu_millis, database.memory_bytes)
		)
		.sort(
			(a, b) =>
				Number(a.pool === 'system') - Number(b.pool === 'system') ||
				ratio(a) - ratio(b) ||
				a.hostname.localeCompare(b.hostname)
		);
}

export function newInstance(
	db: MockDb,
	node: MockNode,
	now: number,
	state: InstanceState = 'pending'
): MockDbInstance {
	return {
		id: uuid(now),
		node_id: node.id,
		state,
		since: now,
		address: freeAddress(db, node),
		started_at: state === 'running' || state === 'sleeping' ? iso(now) : null
	};
}

// ------------------------------------------------------------------ managed variables

const HOST = 'db.oxarium.internal:5432';
const url = (login: string, ref: string) =>
	`postgres://${login}.${ref}:${newPassword()}@${HOST}/main`;

function setManaged(db: MockDb, environmentId: string, key: string, value: string, now: number) {
	const existing = db.variables.find((v) => v.environment_id === environmentId && v.key === key);
	if (existing) {
		existing.value = value;
		existing.managed = true;
		existing.updated_at = iso(now);
		existing.updated_by = SYSTEM_ACTOR;
	} else {
		db.variables.push({
			environment_id: environmentId,
			key,
			value,
			managed: true,
			updated_at: iso(now),
			updated_by: SYSTEM_ACTOR
		});
	}
}

export function managedKeys(database: MockDatabase): string[] {
	// An app is given its database under the names of its own compose file.
	if (database.kind === 'apps') return [];
	return database.kind === 'workspace'
		? ['WORKSPACE_DATABASE_URL']
		: ['DATABASE_URL', 'DATABASE_MIGRATION_URL'];
}

/** Environments whose variables a database writes. */
function managedEnvironments(db: MockDb, database: MockDatabase): string[] {
	if (database.kind === 'project') return database.environment_id ? [database.environment_id] : [];
	if (database.kind === 'apps') return [];
	const projects = new Set(
		db.projects.filter((p) => p.workspace_id === database.workspace_id).map((p) => p.id)
	);
	return db.environments.filter((e) => projects.has(e.project_id)).map((e) => e.id);
}

/**
 * Writes (or, for a rotation, rewrites) the managed URLs. A project database sets DATABASE_URL and
 * DATABASE_MIGRATION_URL in its environment, replacing values people set; the Workspace DB sets
 * WORKSPACE_DATABASE_URL in every environment of every project, with that project's own role.
 */
export function writeManagedVariables(
	db: MockDb,
	database: MockDatabase,
	now = Date.now(),
	only?: 'app' | 'migration'
): void {
	if (database.kind === 'project') {
		const envId = database.environment_id;
		if (!envId) return;
		if (only !== 'migration') setManaged(db, envId, 'DATABASE_URL', url('app', database.ref), now);
		if (only !== 'app')
			setManaged(db, envId, 'DATABASE_MIGRATION_URL', url('migration', database.ref), now);
		return;
	}
	if (only === 'migration') return;
	for (const envId of managedEnvironments(db, database)) {
		const env = db.environments.find((e) => e.id === envId)!;
		const project = db.projects.find((p) => p.id === env.project_id)!;
		setManaged(db, envId, 'WORKSPACE_DATABASE_URL', url(projectRole(project), database.ref), now);
	}
}

export function removeManagedVariables(db: MockDb, database: MockDatabase): void {
	const envs = new Set(managedEnvironments(db, database));
	const keys = new Set(managedKeys(database));
	db.variables = db.variables.filter(
		(v) => !(v.managed && envs.has(v.environment_id) && keys.has(v.key))
	);
}

/** New projects and environments get WORKSPACE_DATABASE_URL too. */
function syncWorkspaceVariables(db: MockDb, now: number): void {
	for (const database of db.databases) {
		if (database.kind !== 'workspace' || database.status === 'deleting') continue;
		for (const envId of managedEnvironments(db, database)) {
			if (
				db.variables.some((v) => v.environment_id === envId && v.key === 'WORKSPACE_DATABASE_URL')
			)
				continue;
			const env = db.environments.find((e) => e.id === envId)!;
			const project = db.projects.find((p) => p.id === env.project_id)!;
			setManaged(db, envId, 'WORKSPACE_DATABASE_URL', url(projectRole(project), database.ref), now);
		}
	}
}

// ------------------------------------------------------------------ creation

export function createDatabase(
	db: MockDb,
	input: {
		kind: MockDatabase['kind'];
		workspace_id: string;
		project_id: string | null;
		environment_id: string | null;
		catalog: SampleCatalogName;
		tier?: DatabaseTier;
		ref?: string;
	},
	now = Date.now()
): MockDatabase {
	const tier = input.tier ?? 'free';
	const settings = TIERS[tier];
	const database: MockDatabase = {
		id: uuid(now),
		ref: input.ref ?? newRef(db),
		kind: input.kind,
		workspace_id: input.workspace_id,
		project_id: input.project_id,
		environment_id: input.environment_id,
		tier,
		status: 'provisioning',
		status_message: null,
		since: now,
		size_bytes: 7_962_624,
		quota_bytes: settings.quota_bytes,
		cpu_millis: settings.cpu_millis,
		memory_bytes: settings.memory_bytes,
		connections: 0,
		last_active: null,
		sleep_after_s: settings.sleep_after_s,
		statement_timeout_ms: 30_000,
		extensions: [],
		installed: [],
		extension_changes: [],
		backups: [],
		backup_due: null,
		catalog: input.catalog,
		access: {},
		instance: null,
		next: null,
		created_at: iso(now)
	};
	db.databases.push(database);
	const node = candidateNodes(db, database, now)[0];
	if (node) {
		database.instance = newInstance(db, node, now);
	} else {
		database.status = 'failed';
		database.status_message = 'unschedulable';
	}
	writeManagedVariables(db, database, now);
	return database;
}

/** Removes databases at once (their environment, project or workspace is being deleted). */
export function dropDatabases(db: MockDb, drop: (d: MockDatabase) => boolean): void {
	const gone = new Set(db.databases.filter(drop).map((d) => d.id));
	if (gone.size === 0) return;
	db.databases = db.databases.filter((d) => !gone.has(d.id));
	db.db_sessions = db.db_sessions.filter((s) => !gone.has(s.database_id));
}

// ------------------------------------------------------------------ backups and the restore window

function backupName(started: number): string {
	return `base_00000001${Math.floor(started / 1000)
		.toString(16)
		.toUpperCase()
		.padStart(16, '0')}`;
}

export function addBackup(database: MockDatabase, started: number, finished: number): void {
	database.backups.push({
		name: backupName(started),
		started_at: iso(started),
		finished_at: iso(finished),
		size_bytes: Math.round(database.size_bytes * 0.37)
	});
	database.backups.sort((a, b) => a.started_at.localeCompare(b.started_at));
	// Retention: 7 full backups.
	database.backups = database.backups.slice(-7);
}

/** Restorable range: oldest retained full backup → last archived WAL (pitr) or newest backup (daily). */
export function restoreWindow(
	database: MockDatabase,
	now = Date.now()
): { earliest: number | null; latest: number | null } {
	if (database.backups.length === 0) return { earliest: null, latest: null };
	const earliest = Date.parse(database.backups[0].started_at);
	const newest = Date.parse(database.backups.at(-1)!.finished_at);
	if (TIERS[database.tier].mode === 'daily') return { earliest, latest: newest };
	// WAL is archived within a minute while Postgres runs; it stops moving while asleep or down.
	const running = ['ready', 'restoring', 'moving', 'provisioning'].includes(database.status);
	const wal = (running ? now : database.since) - 20_000;
	return { earliest, latest: Math.max(newest, wal) };
}

/** Why a restore target is not acceptable, or null. */
export function checkRestoreTarget(
	database: MockDatabase,
	target: RestoreTarget,
	now = Date.now()
): 'daily_mode' | 'out_of_range' | null {
	if ('backup' in target) {
		return database.backups.some((b) => b.name === target.backup) ? null : 'out_of_range';
	}
	if (TIERS[database.tier].mode === 'daily') return 'daily_mode';
	const at = Date.parse(target.time);
	const { earliest, latest } = restoreWindow(database, now);
	if (earliest === null || latest === null || !(at >= earliest && at <= latest))
		return 'out_of_range';
	return null;
}

// ------------------------------------------------------------------ operations

/** Make-before-break: the replacement is built on `node`, then takes over. */
export function startRestore(db: MockDb, database: MockDatabase, now = Date.now()): boolean {
	const current = database.instance
		? db.nodes.find((n) => n.id === database.instance!.node_id)
		: undefined;
	const node =
		current && !onDownNode(db, database, now) && current.status !== 'removed'
			? current
			: candidateNodes(db, database, now)[0];
	if (!node) return false;
	database.next = newInstance(db, node, now);
	database.status = 'restoring';
	database.status_message = null;
	database.since = now;
	return true;
}

export function startMove(
	db: MockDb,
	database: MockDatabase,
	node: MockNode,
	now = Date.now()
): void {
	if (database.instance && !onDownNode(db, database, now)) {
		database.instance.state = 'stopping';
		database.instance.since = now;
	}
	database.next = newInstance(db, node, now);
	database.status = 'moving';
	database.status_message = null;
	database.since = now;
}

/** Marks a database as active (a query, schema read or login); wakes it if asleep. */
export function touch(database: MockDatabase, now = Date.now()): { woke: boolean } {
	database.last_active = now;
	if (database.status !== 'sleeping') return { woke: false };
	database.status = 'ready';
	database.since = now;
	if (database.instance) {
		database.instance.state = 'running';
		database.instance.since = now;
		database.instance.started_at = iso(now);
	}
	return { woke: true };
}

export function changeExtension(
	database: MockDatabase,
	name: ExtensionName,
	install: boolean,
	now = Date.now()
): void {
	database.extension_changes = database.extension_changes.filter((c) => c.name !== name);
	if (install) {
		if (!database.extensions.includes(name)) database.extensions.push(name);
		if (!database.installed.includes(name))
			database.extension_changes.push({ name, install, at: now + TIMING.extension });
	} else {
		database.extensions = database.extensions.filter((e) => e !== name);
		if (database.installed.includes(name))
			database.extension_changes.push({ name, install, at: now + TIMING.extension });
	}
	database.extensions.sort((a, b) => EXTENSIONS.indexOf(a) - EXTENSIONS.indexOf(b));
}

/** Columns that use an extension's types (dropping it would fail). */
export function extensionDependents(database: MockDatabase, name: ExtensionName): string[] {
	const type = name === 'citext' ? 'citext' : name === 'vector' ? 'vector' : null;
	if (!type) return [];
	return catalogFor(database.catalog).flatMap((schema) =>
		schema.tables.flatMap((table) =>
			table.columns
				.filter((c) => c.type === type)
				.map((c) => `${schema.name}.${table.name}.${c.name}`)
		)
	);
}

/**
 * Whether the server has storage for backups: a bucket or its own disk, as the hosted edition has.
 * One without either (`OXARIUM_S3=off` at the install) runs its databases without backups
 * (`mode: off`) until a bucket is set (`oxa settings storage`).
 */
export const backedUp = (db: MockDb): boolean => {
	if (isCloud(db) || db.hosted) return true;
	const { storage, on_server } = instanceOf(db);
	return storage !== null || on_server;
};

export function requestBackup(database: MockDatabase, now = Date.now()): void {
	database.backup_due ??= now + TIMING.backup;
}

/** Tier change: new sizing and backup mode; the database moves to the other pool. */
export function applyTier(database: MockDatabase, tier: DatabaseTier): void {
	const settings = TIERS[tier];
	database.tier = tier;
	database.cpu_millis = settings.cpu_millis;
	database.memory_bytes = Math.max(
		settings.memory_bytes,
		tier === 'paid' ? database.memory_bytes : 0
	);
	database.quota_bytes = settings.quota_bytes;
	database.sleep_after_s = settings.sleep_after_s;
}

// ------------------------------------------------------------------ the clock

function systemEvent(
	db: MockDb,
	database: MockDatabase,
	action: string,
	at: number,
	metadata = {}
) {
	const event: MockAudit = {
		id: uuid(at),
		workspace_id: database.workspace_id,
		occurred_at: iso(at),
		actor: SYSTEM_ACTOR,
		action,
		resource: { type: 'database', id: database.id, name: database.ref },
		project_id: database.project_id,
		ip: null,
		metadata
	};
	db.audit.unshift(event);
}

function step(db: MockDb, database: MockDatabase, now: number): void {
	// Extension changes and requested backups land on time whatever the status.
	for (const change of database.extension_changes.filter((c) => c.at <= now)) {
		database.installed = change.install
			? [...new Set([...database.installed, change.name])]
			: database.installed.filter((e) => e !== change.name);
	}
	database.extension_changes = database.extension_changes.filter((c) => c.at > now);
	if (database.backup_due !== null && database.backup_due <= now) {
		if (backedUp(db)) addBackup(database, database.backup_due - TIMING.backup, database.backup_due);
		database.backup_due = null;
	}

	const down = onDownNode(db, database, now);
	switch (database.status) {
		case 'provisioning': {
			if (!database.instance) return;
			if (down) return fail(db, database, now);
			const at = database.since + TIMING.provision;
			if (now < at) return;
			database.instance.state = 'running';
			database.instance.since = at;
			database.instance.started_at = iso(at);
			database.status = 'ready';
			database.since = at;
			database.last_active = at;
			// The first full backup is taken right away: it starts the restore window.
			if (backedUp(db)) addBackup(database, at, at + 1_000);
			systemEvent(db, database, 'database.ready', at);
			return;
		}
		case 'restoring':
		case 'moving': {
			const duration = database.status === 'restoring' ? TIMING.restore : TIMING.move;
			const at = database.since + duration;
			if (now < at || !database.next) return;
			const restored = database.status === 'restoring';
			database.instance = { ...database.next, state: 'running', since: at, started_at: iso(at) };
			database.next = null;
			database.status = 'ready';
			database.status_message = null;
			database.since = at;
			database.last_active = Math.max(database.last_active ?? 0, at);
			if (restored) systemEvent(db, database, 'database.restored', at);
			return;
		}
		case 'ready':
		case 'sleeping': {
			if (down) return fail(db, database, now);
			const node = db.nodes.find((n) => n.id === database.instance?.node_id);
			// Draining a database server moves its databases one at a time.
			if (
				node?.status === 'draining' &&
				!db.databases.some((d) => d.status === 'moving' && d.instance?.node_id === node.id)
			) {
				const target = candidateNodes(db, database, now).find((n) => n.id !== node.id);
				if (target) return startMove(db, database, target, now);
			}
			// The agent stops an idle instance: no client connections and no recent activity.
			if (
				database.status === 'ready' &&
				database.sleep_after_s !== null &&
				database.connections === 0
			) {
				const idleSince = Math.max(database.last_active ?? 0, database.since);
				const at = idleSince + sleepAfterMs();
				if (now >= at) {
					database.status = 'sleeping';
					database.since = at;
					if (database.instance) {
						database.instance.state = 'sleeping';
						database.instance.since = at;
					}
				}
			}
			return;
		}
		case 'failed': {
			// Back when the server reports again.
			if (database.status_message === 'node_down' && database.instance && !down) {
				database.status = 'ready';
				database.status_message = null;
				database.since = now;
				database.last_active = now;
				database.instance.state = 'running';
				database.instance.since = now;
			}
			return;
		}
		default:
			return;
	}
}

function fail(db: MockDb, database: MockDatabase, now: number): void {
	database.status = 'failed';
	database.status_message = 'node_down';
	database.since = now;
	systemEvent(db, database, 'database.failed', now, { reason: 'node_down' });
}

/** Advances every database to `now` (runs before each request, like the fleet's tick). */
export function tickDatabases(db: MockDb, now = Date.now()): void {
	if (db.databases.length === 0) return;
	for (const database of db.databases) step(db, database, now);
	db.databases = db.databases.filter(
		(d) => !(d.status === 'deleting' && now - d.since >= TIMING.delete)
	);
	db.db_sessions = db.db_sessions.filter(
		(s) => Date.parse(s.expires_at) > now && db.databases.some((d) => d.id === s.database_id)
	);
	syncWorkspaceVariables(db, now);
}

// ------------------------------------------------------------------ views (contract shapes)

/**
 * A self-hosted server has no quota: the size of the serving node's data disk (database.md
 * "Self-hosted servers"); the cloud keeps the database's own.
 */
/**
 * For the pictures: `sessionStorage['oxarium-mock-disk-full'] = '1'` is a self-hosted server
 * whose disk is almost full, so its ready databases are read-only (`disk_full`).
 */
function diskFull(db: MockDb, database: MockDatabase): boolean {
	return (
		!db.cloud &&
		!db.hosted &&
		database.status === 'ready' &&
		typeof sessionStorage !== 'undefined' &&
		sessionStorage.getItem('oxarium-mock-disk-full') === '1'
	);
}

export function shownQuota(db: MockDb, database: MockDatabase): number {
	if (db.cloud || db.hosted) return database.quota_bytes;
	const node = db.nodes.find((n) => n.id === database.instance?.node_id);
	return node?.capacity.disk_bytes ?? database.quota_bytes;
}

/** A database's backups on a server with storage: daily or point in time, by its tier. */
function backupOf(
	database: MockDatabase,
	earliest: number | null,
	latest: number | null,
	lastBackup: number | null,
	now: number
) {
	return {
		mode: TIERS[database.tier].mode,
		retention_days: 7,
		earliest_restore_at: earliest === null ? null : iso(earliest),
		latest_restore_at: latest === null ? null : iso(latest),
		last_backup_at: lastBackup === null ? null : iso(lastBackup),
		healthy:
			database.status_message !== 'archive_failing' &&
			(lastBackup === null
				? now - Date.parse(database.created_at) < 36 * HOUR
				: now - lastBackup < 36 * HOUR) &&
			!database.retention_failed,
		retention_failed_at: database.retention_failed?.at ?? null,
		retention_error: database.retention_failed?.error ?? null,
		storage_bytes:
			database.backups.length === 0
				? null
				: database.backups.reduce((sum, b) => sum + b.size_bytes, 0)
	};
}

export function databaseView(db: MockDb, database: MockDatabase, now = Date.now()) {
	const { earliest, latest } = restoreWindow(database, now);
	const newest = database.backups.at(-1);
	const lastBackup = newest ? Date.parse(newest.finished_at) : null;
	const users: Record<string, string> = {};
	const userProjects: Record<string, { project_id: string; project_name: string }> = {};
	if (database.kind === 'project') {
		for (const role of ['app', 'migration', 'readonly']) users[role] = `${role}.${database.ref}`;
	} else if (database.kind === 'workspace') {
		for (const role of ['migration', 'readonly']) users[role] = `${role}.${database.ref}`;
		for (const project of db.projects.filter((p) => p.workspace_id === database.workspace_id)) {
			const role = projectRole(project);
			users[role] = `${role}.${database.ref}`;
			userProjects[role] = { project_id: project.id, project_name: project.name };
		}
	}
	return {
		id: database.id,
		ref: database.ref,
		kind: database.kind,
		workspace_id: database.workspace_id,
		project_id: database.project_id,
		environment_id: database.environment_id,
		tier: database.tier,
		status: database.status,
		status_message: diskFull(db, database) ? 'disk_full' : database.status_message,
		postgres_version: '18',
		size_bytes: database.status === 'provisioning' ? null : database.size_bytes,
		quota_bytes: shownQuota(db, database),
		connections:
			database.status === 'ready'
				? database.connections
				: database.status === 'sleeping'
					? 0
					: null,
		last_active_at: database.last_active === null ? null : iso(database.last_active),
		sleep_after_s: database.sleep_after_s,
		statement_timeout_ms: database.statement_timeout_ms,
		extensions: [...database.extensions],
		connection: {
			host: 'db.oxarium.internal',
			port: 5432,
			database: 'main',
			users,
			user_projects: userProjects,
			variables: managedKeys(database),
			previous_until: Object.fromEntries(
				Object.entries(database.previous_until ?? {})
					.filter(([role, until]) => role in users && until > now)
					.map(([role, until]) => [role, iso(until)])
			)
		},
		backup: backedUp(db)
			? backupOf(database, earliest, latest, lastBackup, now)
			: {
					mode: 'off' as const,
					retention_days: 7,
					earliest_restore_at: null,
					latest_restore_at: null,
					last_backup_at: null,
					healthy: false,
					retention_failed_at: null,
					retention_error: null,
					storage_bytes: null
				},
		restored_from: database.restored_from ?? null,
		maintenance_window: database.maintenance_window ?? null,
		maintenance: database.maintenance ?? null,
		created_at: database.created_at
	};
}

export function adminDatabaseView(db: MockDb, database: MockDatabase, now = Date.now()) {
	const node = database.instance
		? db.nodes.find((n) => n.id === database.instance!.node_id)
		: undefined;
	const workspace = db.workspaces.find((w) => w.id === database.workspace_id);
	return {
		...databaseView(db, database, now),
		workspace_name: workspace?.name ?? '',
		project_name: projectOf(db, database)?.name ?? null,
		environment_name: environmentOf(db, database)?.name ?? null,
		node_id: database.instance?.node_id ?? null,
		node_hostname: node?.hostname ?? null,
		instance_id: database.instance?.id ?? null,
		memory_bytes: database.memory_bytes
	};
}

/** Database instances on a node, as fleet Instance rows (`workload_name` postgres). */
export function databaseInstanceViews(db: MockDb, nodeId: string) {
	const node = db.nodes.find((n) => n.id === nodeId);
	return db.databases.flatMap((database) =>
		[database.instance, database.next]
			.filter((i): i is MockDbInstance => i !== null && i.node_id === nodeId)
			.map((instance) => ({
				id: instance.id,
				kind: 'postgres' as const,
				workload_id: database.id,
				workload_name: 'postgres',
				node_id: nodeId,
				node_hostname: node?.hostname ?? '',
				generation: 1,
				state: instance.state,
				healthy: instance.state === 'running' ? true : null,
				address: instance.address,
				restarts: 0,
				started_at: instance.started_at,
				message: null
			}))
	);
}

export function extensionsView(database: MockDatabase) {
	return EXTENSIONS.map((name) => {
		const installed = database.installed.includes(name);
		return { name, installed, version: installed ? EXTENSION_VERSIONS[name] : null };
	});
}

/** A stable stand-in for a file digest: 64 hex characters from the name. */
function fakeSha256(text: string): string {
	let out = '';
	let h = 2166136261;
	for (let round = 0; out.length < 64; round++) {
		for (const char of text + String(round)) h = Math.imul(h ^ char.charCodeAt(0), 16777619);
		out += (h >>> 0).toString(16).padStart(8, '0');
	}
	return out.slice(0, 64);
}

/** The applied migrations: the rows of `_platform.migrations`, oldest first. */
export function migrationsView(database: MockDatabase) {
	const table = catalogFor(database.catalog)
		.find((schema) => schema.name === '_platform')
		?.tables.find((candidate) => candidate.name === 'migrations');
	return Array.from({ length: table?.rows ?? 0 }, (_, i) => {
		const [name, appliedAt] = table!.row(i);
		const at = new Date(String(appliedAt).replace(' ', 'T').replace(/\+00$/, 'Z'));
		return {
			name: String(name),
			sha256: fakeSha256(String(name)),
			applied_at: (Number.isNaN(at.getTime()) ? new Date(database.created_at) : at).toISOString(),
			deployment_id: null
		};
	});
}

export function schemaView(database: MockDatabase) {
	return {
		// With the tables made in the console's form (see ./data-api), and by name, as the server does.
		schemas: [...catalogWith(database)]
			.sort((a, b) => (a.name < b.name ? -1 : 1))
			.map((schema) => ({
				name: schema.name,
				locked: schema.locked,
				tables: schema.tables.map((table) => ({
					name: table.name,
					kind: table.kind,
					rows_estimate: table.kind === 'view' ? null : table.rows,
					size_bytes: table.size_bytes,
					columns: table.columns.map((c) => ({
						name: c.name,
						type: c.type,
						nullable: c.nullable,
						primary_key: c.primary_key,
						default: c.default
					}))
				}))
			}))
	};
}
