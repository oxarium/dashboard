// Database endpoints of the mock (development only), following contract/database.md:
// permissions per role and token scope, approvals for tokens on production (applied when approved,
// or retried with X-Approval-Id for sessions and write queries), audit events, and the simulated
// lifecycle in ./databases. SQL runs against sample data (./sql, ./catalog).
import type {
	ApprovalAction,
	DatabaseTier,
	DbRole,
	ExtensionName,
	DatabaseAnnotation,
	GrantPrivilege,
	MaintenanceWindow,
	RestoreTarget,
	Role,
	WorkspaceDatabaseGrant
} from '#lib/api/types.js';
import { hasRole } from '#lib/api/types.js';
import {
	DATABASE_STATUSES,
	DATABASE_TIERS,
	DB_ROLES,
	EXTENSIONS,
	GRANT_PRIVILEGES
} from '#lib/features/databases/constants.js';
import { catalogFor } from './catalog';
import { catalogWith, recordStatement } from './data-api';
import { freeActiveLimit, markConfigStale } from './compute';
import { metricsOf } from './database-metrics';
import {
	DAY,
	Problem,
	actorOf,
	approvalView,
	audit,
	changeReason,
	empty,
	fail,
	isOperator,
	json,
	noRoom,
	now,
	paginate,
	projectById,
	requireAccount,
	requireOperator,
	requireRole,
	requireScope,
	roleIn,
	str,
	validate,
	type Ctx,
	type Handler
} from './context';
import { fitsOn, freeMemoryOn } from './fleet';
import {
	told,
	uuid,
	type DatabaseApprovalPayload,
	type MockApproval,
	type MockDatabase,
	type MockDb,
	type MockEnvironment,
	type MockProject
} from './db';
import {
	BUSY,
	SERVING,
	TIMING,
	adminDatabaseView,
	applyTier,
	backedUp,
	candidateNodes,
	changeExtension,
	checkRestoreTarget,
	createDatabase,
	newRef,
	databaseView,
	environmentOf,
	extensionDependents,
	extensionsView,
	isProduction,
	newLogin,
	newPassword,
	onDownNode,
	projectOf,
	projectRole,
	removeManagedVariables,
	requestBackup,
	schemaView,
	shownQuota,
	startMove,
	startRestore,
	touch,
	writeManagedVariables,
	migrationsView
} from './databases';
import { SqlError, executeSql } from './sql';

const HOUR = 3_600_000;
const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

// ------------------------------------------------------------------ lookups and permissions

// ------------------------------------------------------------------ maintenance (#34, #35)

const WEEKDAY_INDEX = { sun: 0, mon: 1, tue: 2, wed: 3, thu: 4, fri: 5, sat: 6 } as const;
const NOTICE_MS = 10 * 60_000;
const RANGE_MS = { '1h': 3600_000, '24h': DAY, '7d': 7 * DAY, '30d': 30 * DAY } as const;

/** A valid window, null (clears it) or undefined (not sent); anything else is a 422. */
function parseWindow(value: unknown): MaintenanceWindow | null | undefined {
	if (value === undefined || value === null) return value;
	const ok =
		typeof value === 'object' &&
		Object.keys(value).every((key) => key === 'weekday' || key === 'hour') &&
		'hour' in value &&
		Number.isInteger(value.hour) &&
		(value.hour as number) >= 0 &&
		(value.hour as number) <= 23 &&
		'weekday' in value &&
		(value.weekday === null ||
			(typeof value.weekday === 'string' && value.weekday in WEEKDAY_INDEX));
	validate([['maintenance_window', ok, 'invalid_format']]);
	return value as MaintenanceWindow;
}

/** The next start of the window at least the notice ahead; with no window, the notice itself. */
function nextWindowStart(window: MaintenanceWindow | null | undefined, now: number): number {
	const earliest = now + NOTICE_MS;
	if (!window) return earliest;
	const start = new Date(earliest);
	start.setUTCMinutes(0, 0, 0);
	start.setUTCHours(window.hour);
	while (
		start.getTime() < earliest ||
		(window.weekday !== null && start.getUTCDay() !== WEEKDAY_INDEX[window.weekday])
	) {
		start.setUTCDate(start.getUTCDate() + 1);
	}
	return start.getTime();
}

/** An audit event as a graph marker, like the backend's `annotation_of`. */
function annotationOf(
	action: string,
	meta: Record<string, unknown>
): Pick<DatabaseAnnotation, 'kind' | 'summary'> | null {
	const changed = Object.keys(meta).filter((key) => {
		const value = meta[key];
		return typeof value === 'object' && value !== null && 'to' in value;
	});
	switch (action) {
		case 'database.updated':
		case 'database.settings_updated':
			return { kind: 'settings', summary: `Settings changed: ${changed.join(', ')}` };
		case 'database.extension_added':
			return { kind: 'settings', summary: `Extension ${String(meta.extension)} added` };
		case 'database.extension_removed':
			return { kind: 'settings', summary: `Extension ${String(meta.extension)} removed` };
		case 'database.maintenance_done':
			return {
				kind: 'restart',
				summary: `${meta.kind === 'image_update' ? 'Image update' : 'Restart'} (${String(meta.result)})`
			};
		case 'database.tier_changed':
			return { kind: 'settings', summary: 'Tier changed' };
		case 'database.crash_loop':
			return { kind: 'restart', summary: 'Restarting after crashes' };
		case 'database.oom_killed':
			return { kind: 'oom', summary: 'Out of memory: Postgres was killed' };
		case 'database.moved':
			return { kind: 'move', summary: 'Moved to another server' };
		case 'database.restored':
			return { kind: 'restore', summary: 'Restored' };
		case 'database.migrations_applied':
			return { kind: 'migration', summary: 'Migrations applied' };
		case 'database.failed':
			return { kind: 'failure', summary: 'Failed' };
		default:
			return null;
	}
}

const resourceOf = (database: MockDatabase) => ({
	type: 'database',
	id: database.id,
	name: database.ref
});

/** A database the caller can see (404 otherwise, also for tokens of another project). */
/** A server without storage for backups has none to take, restore, or pause into (501). */
function needsStorage(ctx: Ctx): void {
	if (!backedUp(ctx.db)) fail(501, 'not_supported');
}

function databaseOr404(ctx: Ctx): MockDatabase {
	const database = ctx.db.databases.find((d) => d.id === ctx.params.database);
	if (!database) return fail(404, 'not_found');
	roleIn(ctx, database.workspace_id);
	const p = ctx.principal;
	if (p?.kind === 'token' && p.token.project_id && p.token.project_id !== database.project_id)
		fail(404, 'not_found');
	return database;
}

/**
 * The permission table of contract/database.md:
 * - `read`: list/get, backups, schema, extensions: viewer+ | databases:read
 * - `use`: read-only query, readonly login: developer+ | databases:read
 * - `write`: create, write query, app/migration login, restore, rotate, extensions, backup:
 *   developer+ (production: admin+) | databases:write (production: approval)
 * - `admin`: settings, delete, Workspace DB create and access: admin+, humans only
 * Returns 'approval' when a token's request must wait for an owner or admin.
 */
function authorize(
	ctx: Ctx,
	database: Pick<MockDatabase, 'workspace_id' | 'kind'>,
	need: 'read' | 'use' | 'write' | 'admin',
	production: boolean
): 'ok' | 'approval' {
	const p = ctx.principal;
	if (!p) return fail(401, 'unauthenticated');
	if (p.kind === 'token') {
		roleIn(ctx, database.workspace_id);
		if (need === 'admin') fail(403, 'forbidden');
		requireScope(ctx, need === 'write' ? 'databases:write' : 'databases:read');
		if (need !== 'write' || !production) return 'ok';
		// An approval names a project and an environment; the Workspace DB and the apps' Postgres
		// have neither, so their changes are for people only.
		if (database.kind !== 'project') fail(403, 'forbidden');
		return 'approval';
	}
	const role = roleIn(ctx, database.workspace_id);
	const min: Role =
		need === 'read'
			? 'viewer'
			: need === 'use'
				? 'developer'
				: need === 'admin' || production
					? 'admin'
					: 'developer';
	if (!hasRole(role, min)) fail(403, 'forbidden');
	return 'ok';
}

function serving(database: MockDatabase): void {
	if (!(SERVING as readonly string[]).includes(database.status)) fail(409, 'database_not_ready');
}

function placeOf(db: MockDb, database: MockDatabase) {
	return { env: environmentOf(db, database), project: projectOf(db, database) };
}

/** 202: a token's change on production waits for an owner or admin. */
function holdForApproval(
	ctx: Ctx,
	target: { database: MockDatabase | null; env: MockEnvironment; project: MockProject },
	action: ApprovalAction,
	detail: string,
	payload: DatabaseApprovalPayload
): Response {
	const { database, env, project } = target;
	const approval: MockApproval = {
		id: uuid(),
		workspace_id: project.workspace_id,
		status: 'pending',
		action,
		resource: {
			project_id: project.id,
			project_name: project.name,
			environment_id: env.id,
			environment_name: env.name,
			environment_kind: env.kind,
			key: null,
			database_id: database?.id ?? null,
			database_ref: database?.ref ?? null,
			detail
		},
		requested_by: actorOf(ctx.principal!),
		requested_at: now(),
		expires_at: new Date(Date.now() + 7 * DAY).toISOString(),
		decided_by: null,
		decided_at: null,
		note: null,
		value: null,
		reason: changeReason(ctx),
		payload,
		retry_used: false
	};
	ctx.db.approvals.unshift(approval);
	audit(
		ctx,
		project.workspace_id,
		'approval.requested',
		database ? resourceOf(database) : { type: 'database', id: null, name: env.name },
		{ project_id: project.id, metadata: { action, environment: env.name, detail } }
	);
	return json(202, approvalView(approval));
}

/**
 * A retry of a request whose approval was granted (`X-Approval-Id`): single use, valid for an hour
 * after the decision, for the same action and database. Returns false when there is no header.
 */
function useApproval(ctx: Ctx, database: MockDatabase, action: ApprovalAction): boolean {
	const id = ctx.req.headers.get('x-approval-id');
	if (!id) return false;
	const approval = ctx.db.approvals.find((a) => a.id === id.trim());
	const valid =
		approval !== undefined &&
		approval.workspace_id === database.workspace_id &&
		approval.status === 'approved' &&
		approval.action === action &&
		approval.resource.database_id === database.id &&
		!approval.retry_used &&
		approval.decided_at !== null &&
		approval.decided_at !== undefined &&
		Date.now() - Date.parse(approval.decided_at) <= HOUR;
	if (!valid) fail(409, 'approval_invalid');
	approval!.retry_used = true;
	return true;
}

/** Production databases need a project and environment to hold an approval. */
function approvalTarget(ctx: Ctx, database: MockDatabase) {
	const { env, project } = placeOf(ctx.db, database);
	if (!env || !project) return fail(403, 'forbidden');
	return { database, env, project };
}

const duration = (seconds: number) =>
	seconds % 3600 === 0
		? `${seconds / 3600} h`
		: seconds % 60 === 0
			? `${seconds / 60} min`
			: `${seconds} s`;

function auditDatabase(
	ctx: Ctx,
	database: MockDatabase,
	action: string,
	metadata: Record<string, unknown> = {}
): void {
	const env = environmentOf(ctx.db, database);
	audit(ctx, database.workspace_id, action, resourceOf(database), {
		project_id: database.project_id,
		metadata: { ...(env ? { environment: env.name } : {}), ...metadata }
	});
}

// ------------------------------------------------------------------ operations shared with approvals

function doRestore(ctx: Ctx, database: MockDatabase, target: RestoreTarget): void {
	if (!startRestore(ctx.db, database)) fail(409, 'conflict');
	auditDatabase(ctx, database, 'database.restore_requested', {
		target: 'time' in target ? target.time : target.backup
	});
}

/** The old password lasts until the app has restarted: here 24 h, the most it may. */
const PREVIOUS_FOR = 24 * 60 * 60 * 1000;

/** One rotation of a login at a time, unless the password leaked (database.md). */
function rotationInProgress(database: MockDatabase, role: string, immediately: boolean) {
	if (!immediately && (database.previous_until?.[role] ?? 0) > Date.now())
		fail(409, 'rotation_in_progress');
}

function doRotate(
	ctx: Ctx,
	database: MockDatabase,
	role: 'app' | 'migration',
	immediately = false
): void {
	writeManagedVariables(ctx.db, database, Date.now(), role);
	database.previous_until ??= {};
	if (immediately) delete database.previous_until[role];
	else database.previous_until[role] = Date.now() + PREVIOUS_FOR;
	auditDatabase(ctx, database, 'database.credentials_rotated', {
		role,
		...(immediately ? { immediately: true } : {})
	});
}

function doExtension(ctx: Ctx, database: MockDatabase, name: ExtensionName, install: boolean) {
	changeExtension(database, name, install);
	auditDatabase(
		ctx,
		database,
		install ? 'database.extension_added' : 'database.extension_removed',
		{
			extension: name
		}
	);
}

function doBackup(ctx: Ctx, database: MockDatabase): void {
	requestBackup(database);
	auditDatabase(ctx, database, 'database.backup_requested');
}

function doCreate(ctx: Ctx, env: MockEnvironment, project: MockProject): MockDatabase {
	const database = createDatabase(ctx.db, {
		kind: 'project',
		workspace_id: project.workspace_id,
		project_id: project.id,
		environment_id: env.id,
		catalog: 'starter'
	});
	auditDatabase(ctx, database, 'database.created', { tier: database.tier });
	// Its address is a new variable, which what already runs does not have.
	markConfigStale(ctx.db, project.id, env.id);
	return database;
}

/**
 * Applies an approved database change (called by POST /v1/approvals/{id}/approve). Session and
 * write-query approvals run nothing: the requester retries with X-Approval-Id. Changes that no
 * longer apply (the database is gone or busy) are skipped.
 */
export function applyDatabaseApproval(ctx: Ctx, approval: MockApproval): void {
	const payload = approval.payload;
	if (!payload || payload.kind === 'retry') return;
	// The change is made on the requester's behalf.
	const asRequester: Ctx = { ...ctx, principal: ctx.principal };
	const requester = ctx.db.tokens.find((t) => t.id === approval.requested_by.id);
	if (requester) asRequester.principal = { kind: 'token', token: requester };
	if (payload.kind === 'create') {
		const env = ctx.db.environments.find((e) => e.id === payload.environment_id);
		const project = env && ctx.db.projects.find((p) => p.id === env.project_id);
		if (!env || !project || ctx.db.databases.some((d) => d.environment_id === env.id)) return;
		const database = doCreate(asRequester, env, project);
		approval.resource.database_id = database.id;
		approval.resource.database_ref = database.ref;
		return;
	}
	const database = ctx.db.databases.find((d) => d.id === approval.resource.database_id);
	if (!database || database.status === 'deleting') return;
	try {
		if (payload.kind === 'backup') doBackup(asRequester, database);
		else if (payload.kind === 'rotate')
			doRotate(asRequester, database, payload.role, payload.immediately);
		else if (payload.kind === 'extension') {
			if (payload.install || extensionDependents(database, payload.name).length === 0)
				doExtension(asRequester, database, payload.name, payload.install);
		} else if (
			(BUSY as readonly string[]).includes(database.status) === false &&
			checkRestoreTarget(database, payload.target) === null
		) {
			doRestore(asRequester, database, payload.target);
		}
	} catch (error) {
		if (!(error instanceof Problem)) throw error;
	}
}

// ------------------------------------------------------------------ request parsing

function restoreTarget(body: Record<string, unknown>): RestoreTarget | null {
	const target = body.target as Record<string, unknown> | undefined;
	if (!target || typeof target !== 'object') return null;
	if (typeof target.time === 'string' && !Number.isNaN(Date.parse(target.time)))
		return { time: target.time };
	if (typeof target.backup === 'string' && target.backup) return { backup: target.backup };
	return null;
}

function extensionParam(ctx: Ctx): ExtensionName {
	const name = ctx.params.extension ?? '';
	if (!(EXTENSIONS as readonly string[]).includes(name)) fail(422, 'extension_not_allowed');
	return name as ExtensionName;
}

function workspaceDatabase(db: MockDb, workspaceId: string): MockDatabase | undefined {
	return db.databases.find((d) => d.kind === 'workspace' && d.workspace_id === workspaceId);
}

function accessView(db: MockDb, database: MockDatabase, project: MockProject) {
	return {
		project_id: project.id,
		project_name: project.name,
		role: projectRole(project),
		grants: database.access[project.id] ?? []
	};
}

function checkGrants(value: unknown, database: MockDatabase): WorkspaceDatabaseGrant[] {
	const shared = catalogFor(database.catalog).find((s) => s.name === 'shared');
	const tables = new Set(shared?.tables.map((t) => t.name));
	if (!Array.isArray(value))
		fail(422, 'validation_failed', [{ field: 'grants', code: 'required' }]);
	const errors: { field: string; code: string }[] = [];
	const grants = (value as unknown[]).map((item, i): WorkspaceDatabaseGrant => {
		const grant = (item ?? {}) as Record<string, unknown>;
		const schema = grant.schema ?? 'shared';
		const table = typeof grant.table === 'string' ? grant.table : '';
		const privileges = Array.isArray(grant.privileges) ? (grant.privileges as unknown[]) : [];
		if (schema !== 'shared') errors.push({ field: `grants[${i}].schema`, code: 'invalid_format' });
		if (!/^[a-z_][a-z0-9_]{0,62}$/.test(table))
			errors.push({ field: `grants[${i}].table`, code: table ? 'invalid_format' : 'required' });
		else if (!tables.has(table)) errors.push({ field: `grants[${i}].table`, code: 'not_found' });
		if (
			privileges.length === 0 ||
			new Set(privileges).size !== privileges.length ||
			!privileges.every((p) => (GRANT_PRIVILEGES as readonly unknown[]).includes(p))
		)
			errors.push({ field: `grants[${i}].privileges`, code: 'invalid_format' });
		return {
			schema: 'shared',
			table,
			privileges: [...(privileges as GrantPrivilege[])].sort(
				(a, b) => GRANT_PRIVILEGES.indexOf(a) - GRANT_PRIVILEGES.indexOf(b)
			)
		};
	});
	if (errors.length) fail(422, 'validation_failed', errors);
	return grants;
}

// ------------------------------------------------------------------ routes

/** The annotations of a database since `since`, oldest first, at most 500 (insights.md #34). */
function annotationsSince(ctx: Ctx, database: MockDatabase, since: number): DatabaseAnnotation[] {
	const marks: DatabaseAnnotation[] = [];
	for (const event of ctx.db.audit) {
		if (event.resource?.type !== 'database' || event.resource.id !== database.id) continue;
		if (Date.parse(event.occurred_at) < since) continue;
		const mark = annotationOf(event.action, event.metadata);
		if (mark) marks.push({ at: event.occurred_at, ...mark, detail: event.metadata as never });
	}
	for (const backup of database.backups) {
		if (Date.parse(backup.finished_at) < since) continue;
		marks.push({
			at: backup.finished_at,
			kind: 'backup',
			summary: `Backup ${backup.name}`,
			detail: { name: backup.name, size_bytes: backup.size_bytes } as never
		});
	}
	marks.sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
	return marks.slice(-500);
}

export const databaseRoutes: [method: string, pattern: string, handler: Handler][] = [
	[
		'GET',
		'/v1/projects/:project/databases',
		(ctx) => {
			const project = ctx.db.projects.find((p) => p.id === ctx.params.project);
			if (!project) return fail(404, 'not_found');
			roleIn(ctx, project.workspace_id);
			requireScope(ctx, 'databases:read', project.id);
			const envs = ctx.db.environments.filter((e) => e.project_id === project.id);
			const order = (envId: string | null) => {
				const env = envs.find((e) => e.id === envId);
				return `${env?.kind === 'production' ? 0 : 1}${env?.name ?? ''}`;
			};
			const items = ctx.db.databases
				.filter((d) => d.kind === 'project' && d.project_id === project.id)
				.sort((a, b) => order(a.environment_id).localeCompare(order(b.environment_id)))
				.map((d) => databaseView(ctx.db, d));
			return json(200, { data: items });
		}
	],
	[
		'GET',
		'/v1/environments/:env/database',
		(ctx) => {
			const env = ctx.db.environments.find((e) => e.id === ctx.params.env);
			const project = env && ctx.db.projects.find((p) => p.id === env.project_id);
			if (!env || !project) return fail(404, 'not_found');
			roleIn(ctx, project.workspace_id);
			requireScope(ctx, 'databases:read', project.id);
			const database = ctx.db.databases.find(
				(d) => d.kind === 'project' && d.environment_id === env.id
			);
			if (!database) return fail(404, 'not_found');
			return json(200, databaseView(ctx.db, database));
		}
	],
	[
		'POST',
		'/v1/environments/:env/database',
		(ctx) => {
			const env = ctx.db.environments.find((e) => e.id === ctx.params.env);
			const project = env && ctx.db.projects.find((p) => p.id === env.project_id);
			if (!env || !project) return fail(404, 'not_found');
			roleIn(ctx, project.workspace_id);
			if (ctx.principal?.kind === 'token') requireScope(ctx, 'databases:write', project.id);
			const decision = authorize(
				ctx,
				{ workspace_id: project.workspace_id, kind: 'project' },
				'write',
				env.kind === 'production'
			);
			if (ctx.db.databases.some((d) => d.environment_id === env.id)) fail(409, 'database_exists');
			if (decision === 'approval') {
				return holdForApproval(
					ctx,
					{ database: null, env, project },
					'database.create',
					`free database for ${env.name}`,
					{ kind: 'create', environment_id: env.id }
				);
			}
			// Nothing is written over in silence (contract addons.md).
			const taken = ctx.db.variables.some(
				(one) => one.environment_id === env.id && one.key === 'DATABASE_URL' && one.addon
			);
			if (taken) fail(409, 'conflict');
			return json(201, databaseView(ctx.db, doCreate(ctx, env, project)));
		}
	],
	[
		'GET',
		'/v1/databases/:database',
		(ctx) => {
			const database = databaseOr404(ctx);
			authorize(ctx, database, 'read', false);
			return json(200, databaseView(ctx.db, database));
		}
	],
	[
		'PATCH',
		'/v1/databases/:database',
		(ctx) => {
			requireAccount(ctx);
			const database = databaseOr404(ctx);
			authorize(ctx, database, 'admin', true);
			const timeout = ctx.body.statement_timeout_ms;
			const window = parseWindow(ctx.body.maintenance_window);
			validate([
				[
					'statement_timeout_ms',
					timeout === undefined ||
						(Number.isInteger(timeout) &&
							(timeout as number) >= 1000 &&
							(timeout as number) <= 600_000),
					'invalid_format'
				]
			]);
			if (database.status === 'deleting') fail(409, 'database_busy');
			if (typeof timeout === 'number' && timeout !== database.statement_timeout_ms) {
				const from = database.statement_timeout_ms;
				database.statement_timeout_ms = timeout;
				auditDatabase(ctx, database, 'database.settings_updated', {
					statement_timeout_ms: { from, to: timeout }
				});
			}
			const memory = ctx.body.memory_bytes;
			if (memory !== undefined) {
				// Self-hosted servers only, and only an operator (database.md "Self-hosted servers").
				if (ctx.db.cloud || ctx.db.hosted) validate([['memory_bytes', false, 'follows_plan']]);
				const p = ctx.principal;
				if (p?.kind !== 'account' || !isOperator(ctx.db, p.account.id)) fail(403, 'forbidden');
				validate([
					[
						'memory_bytes',
						Number.isInteger(memory) &&
							(memory as number) >= 128 * 2 ** 20 &&
							(memory as number) <= 32 * 2 ** 30,
						'invalid_format'
					]
				]);
				if (['restoring', 'moving'].includes(database.status)) fail(409, 'database_busy');
				const node = ctx.db.nodes.find((n) => n.id === database.instance?.node_id);
				const more = (memory as number) - database.memory_bytes;
				if (node && more > 0 && !fitsOn(ctx.db, node, 0, more))
					noRoom(
						'memory_bytes',
						more,
						Math.max(
							database.memory_bytes,
							Math.min(
								32 * 2 ** 30,
								Math.floor((freeMemoryOn(ctx.db, node) + database.memory_bytes) / 2 ** 20) * 2 ** 20
							)
						),
						'database'
					);
				if (memory !== database.memory_bytes) {
					const from = database.memory_bytes;
					database.memory_bytes = memory as number;
					auditDatabase(ctx, database, 'database.updated', {
						memory_bytes: { from, to: memory }
					});
				}
			}
			const sleep = ctx.body.sleep_after_s;
			if (sleep !== undefined) {
				// As memory: self-hosted servers only, and only an operator (database.md).
				if (ctx.db.cloud || ctx.db.hosted) validate([['sleep_after_s', false, 'follows_plan']]);
				const p = ctx.principal;
				if (p?.kind !== 'account' || !isOperator(ctx.db, p.account.id)) fail(403, 'forbidden');
				validate([
					[
						'sleep_after_s',
						sleep === null ||
							(Number.isInteger(sleep) && (sleep as number) >= 60 && (sleep as number) <= 86_400),
						'out_of_range'
					]
				]);
				if (sleep !== database.sleep_after_s) {
					const from = database.sleep_after_s;
					database.sleep_after_s = sleep as number | null;
					auditDatabase(ctx, database, 'database.updated', { sleep_after_s: { from, to: sleep } });
				}
			}
			const current = database.maintenance_window ?? null;
			if (window !== undefined && JSON.stringify(window) !== JSON.stringify(current)) {
				database.maintenance_window = window;
				auditDatabase(ctx, database, 'database.settings_updated', {
					maintenance_window: { from: current, to: window }
				});
			}
			return json(200, databaseView(ctx.db, database));
		}
	],
	[
		'DELETE',
		'/v1/databases/:database',
		(ctx) => {
			requireAccount(ctx);
			const database = databaseOr404(ctx);
			authorize(ctx, database, 'admin', true);
			if (str(ctx.body, 'confirm_name') !== database.ref) fail(422, 'confirmation_mismatch');
			if (['restoring', 'moving', 'deleting'].includes(database.status)) fail(409, 'database_busy');
			database.status = 'deleting';
			database.status_message = null;
			database.since = Date.now();
			database.next = null;
			if (database.instance) {
				database.instance.state = 'stopping';
				database.instance.since = Date.now();
			}
			removeManagedVariables(ctx.db, database);
			ctx.db.db_sessions = ctx.db.db_sessions.filter((s) => s.database_id !== database.id);
			auditDatabase(ctx, database, 'database.deleted');
			return empty();
		}
	],

	[
		'GET',
		'/v1/databases/:database/annotations',
		(ctx) => {
			requireAccount(ctx);
			const database = databaseOr404(ctx);
			authorize(ctx, database, 'read', false);
			const range = (ctx.url.searchParams.get('range') ?? '24h') as keyof typeof RANGE_MS;
			validate([['range', range in RANGE_MS, 'invalid_format']]);
			return json(200, { data: annotationsSince(ctx, database, Date.now() - RANGE_MS[range]) });
		}
	],
	[
		'GET',
		'/v1/databases/:database/metrics',
		(ctx) => {
			requireAccount(ctx);
			const database = databaseOr404(ctx);
			authorize(ctx, database, 'read', false);
			const range = (ctx.url.searchParams.get('range') ?? '24h') as keyof typeof RANGE_MS;
			validate([['range', range in RANGE_MS, 'invalid']]);
			const since = Date.now() - RANGE_MS[range];
			const metrics = metricsOf(database, range, annotationsSince(ctx, database, since));
			metrics.limits.quota_bytes = shownQuota(ctx.db, database);
			return json(200, metrics);
		}
	],

	// ---------------------------------------------------------------- backups and restore
	[
		'GET',
		'/v1/databases/:database/backups',
		(ctx) => {
			const database = databaseOr404(ctx);
			authorize(ctx, database, 'read', false);
			const view = databaseView(ctx.db, database);
			return json(200, {
				data: [...database.backups].reverse(),
				mode: view.backup.mode,
				earliest_restore_at: view.backup.earliest_restore_at,
				latest_restore_at: view.backup.latest_restore_at
			});
		}
	],
	[
		'POST',
		'/v1/databases/:database/backups',
		(ctx) => {
			const database = databaseOr404(ctx);
			needsStorage(ctx);
			const decision = authorize(ctx, database, 'write', isProduction(ctx.db, database));
			serving(database);
			if (decision === 'approval')
				return holdForApproval(
					ctx,
					approvalTarget(ctx, database),
					'database.backup',
					'full backup',
					{ kind: 'backup' }
				);
			doBackup(ctx, database);
			return empty();
		}
	],
	[
		'POST',
		'/v1/databases/:database/restore',
		(ctx) => {
			// Into a new database in a new preview environment (#30): the source is untouched.
			const database = databaseOr404(ctx);
			needsStorage(ctx);
			authorize(ctx, database, 'write', false);
			const target = restoreTarget(ctx.body);
			if (!target) fail(422, 'validation_failed', [{ field: 'target', code: 'required' }]);
			if (database.kind !== 'project' || !database.project_id) fail(409, 'conflict');
			const problem = checkRestoreTarget(database, target!);
			if (problem === 'daily_mode' || problem === 'out_of_range')
				fail(422, 'restore_target_out_of_range');
			const project = ctx.db.projects.find((p) => p.id === database.project_id)!;
			const ref = newRef(ctx.db);
			const name = str(ctx.body, 'environment_name') || `restore-${ref.slice(0, 8)}`;
			if (!/^[a-z0-9][a-z0-9-]{0,39}$/.test(name))
				fail(422, 'validation_failed', [{ field: 'environment_name', code: 'invalid_format' }]);
			if (ctx.db.environments.some((e) => e.project_id === project.id && e.name === name))
				fail(409, 'name_taken');
			const env = {
				id: uuid(),
				project_id: project.id,
				name,
				kind: 'preview' as const,
				created_at: new Date().toISOString()
			};
			ctx.db.environments.push(env);
			const copy = createDatabase(ctx.db, {
				kind: 'project',
				workspace_id: project.workspace_id,
				project_id: project.id,
				environment_id: env.id,
				catalog: database.catalog,
				tier: database.tier,
				ref
			});
			copy.restored_from = { database_id: database.id, ref: database.ref, target: target! };
			auditDatabase(ctx, copy, 'database.created', {
				tier: copy.tier,
				restored_from: database.ref
			});
			return json(201, databaseView(ctx.db, copy));
		}
	],
	[
		'POST',
		'/v1/databases/:database/restore/in-place',
		(ctx) => {
			const database = databaseOr404(ctx);
			needsStorage(ctx);
			const decision = authorize(ctx, database, 'write', isProduction(ctx.db, database));
			const target = restoreTarget(ctx.body);
			if (!target) fail(422, 'validation_failed', [{ field: 'target', code: 'required' }]);
			if (str(ctx.body, 'confirm_name') !== database.ref) fail(422, 'confirmation_mismatch');
			if ((BUSY as readonly string[]).includes(database.status)) fail(409, 'database_busy');
			const problem = checkRestoreTarget(database, target!);
			// A time target on a daily-backup database is out of range too (contract/database.md).
			if (problem === 'daily_mode' || problem === 'out_of_range')
				fail(422, 'restore_target_out_of_range');
			if (decision === 'approval')
				return holdForApproval(
					ctx,
					approvalTarget(ctx, database),
					'database.restore',
					'time' in target! ? `restore to ${target.time}` : `restore backup ${target!.backup}`,
					{ kind: 'restore', target: target! }
				);
			doRestore(ctx, database, target!);
			return json(200, databaseView(ctx.db, database));
		}
	],
	[
		// database.md "Archive on request": a pause, at once and without a warning.
		'POST',
		'/v1/databases/:database/archive',
		(ctx) => {
			const database = databaseOr404(ctx);
			needsStorage(ctx);
			authorize(ctx, database, 'write', false);
			if (database.kind !== 'project') return fail(404, 'not_found');
			if (database.status !== 'ready' && database.status !== 'sleeping')
				return fail(409, 'database_busy');
			Object.assign(database, { status: 'archived', status_message: null, since: Date.now() });
			auditDatabase(ctx, database, 'database.archive_requested');
			return json(200, databaseView(ctx.db, database));
		}
	],
	[
		'POST',
		'/v1/databases/:database/unarchive',
		(ctx) => {
			const database = databaseOr404(ctx);
			authorize(ctx, database, 'write', false);
			if ((database.status as string) !== 'archived') return fail(409, 'database_busy');
			// On Free it starts a project: not a third one (compute.md "Plan limits").
			const project = ctx.db.projects.find((p) => p.id === database.project_id);
			if (project) freeActiveLimit(ctx.db, project);
			// Restored from its latest backup onto an instance, then ready (`tickDatabases`).
			Object.assign(
				database,
				database.instance
					? { status: 'restoring', next: { ...database.instance }, since: Date.now() }
					: { status: 'ready', since: Date.now() }
			);
			auditDatabase(ctx, database, 'database.unarchived');
			return json(200, databaseView(ctx.db, database));
		}
	],
	[
		'POST',
		'/v1/databases/:database/credentials/rotate',
		(ctx) => {
			const database = databaseOr404(ctx);
			const decision = authorize(ctx, database, 'write', isProduction(ctx.db, database));
			const role = str(ctx.body, 'role');
			validate([
				['role', role === 'app' || role === 'migration', role ? 'invalid_format' : 'required']
			]);
			if (database.status === 'deleting') fail(409, 'database_busy');
			const immediately = ctx.body.immediately === true;
			rotationInProgress(database, role, immediately);
			if (decision === 'approval')
				return holdForApproval(
					ctx,
					approvalTarget(ctx, database),
					'database.credentials_rotate',
					`new password for ${role}`,
					{ kind: 'rotate', role: role as 'app' | 'migration', immediately }
				);
			doRotate(ctx, database, role as 'app' | 'migration', immediately);
			return empty();
		}
	],

	[
		'POST',
		'/v1/projects/:project/workspace-database/rotate-preview',
		(ctx) => {
			const project = projectById(ctx, ctx.params.project ?? '');
			// People who are admin+ only.
			requireAccount(ctx);
			requireRole(ctx, project.workspace_id, 'admin');
			const database = ctx.db.databases.find(
				(d) =>
					d.kind === 'workspace' &&
					d.workspace_id === project.workspace_id &&
					d.status !== 'deleting'
			);
			if (!database) fail(404, 'not_found');
			const workspace = database as MockDatabase;
			const role = `${projectRole(project)}_preview`;
			const immediately = ctx.body.immediately === true;
			rotationInProgress(workspace, role, immediately);
			workspace.previous_until ??= {};
			if (immediately) delete workspace.previous_until[role];
			else workspace.previous_until[role] = Date.now() + PREVIOUS_FOR;
			auditDatabase(ctx, workspace, 'database.credentials_rotated', {
				role: 'preview',
				project_id: project.id,
				...(immediately ? { immediately: true } : {})
			});
			return empty();
		}
	],

	[
		'POST',
		'/v1/databases/:database/connection/reveal',
		(ctx) => {
			const database = databaseOr404(ctx);
			// People who are admin+ only: a token gets 403 and no approval (database.md).
			authorize(ctx, database, 'admin', false);
			const view = databaseView(ctx.db, database);
			const role = str(ctx.body, 'role');
			const projectId = str(ctx.body, 'project_id');
			const byProject = Object.entries(view.connection.user_projects).find(
				([, p]) => p.project_id === projectId
			)?.[0];
			const key = projectId ? byProject : role;
			validate([
				[
					projectId ? 'project_id' : 'role',
					Boolean(key && view.connection.users[key]),
					role || projectId ? 'invalid_format' : 'required'
				]
			]);
			const user = view.connection.users[key as string];
			// The managed variable holds the URL when there is one; other users get a fresh one.
			const url =
				ctx.db.variables.find((v) => v.value?.startsWith(`postgres://${user}:`))?.value ??
				`postgres://${user}:${newPassword()}@db.oxarium.internal:5432/main`;
			const password = url.slice(`postgres://${user}:`.length).split('@')[0];
			auditDatabase(ctx, database, 'database.credentials_revealed', {
				role: key,
				...(projectId ? { project_id: projectId } : {})
			});
			return json(200, { role: key, user, password, url, project_id: projectId || null });
		}
	],

	// ---------------------------------------------------------------- extensions
	[
		'GET',
		'/v1/databases/:database/extensions',
		(ctx) => {
			const database = databaseOr404(ctx);
			authorize(ctx, database, 'read', false);
			return json(200, { data: extensionsView(database) });
		}
	],
	[
		'PUT',
		'/v1/databases/:database/extensions/:extension',
		(ctx) => {
			const database = databaseOr404(ctx);
			const name = extensionParam(ctx);
			const decision = authorize(ctx, database, 'write', isProduction(ctx.db, database));
			if (database.status === 'deleting') fail(409, 'database_busy');
			if (decision === 'approval' && !database.extensions.includes(name))
				return holdForApproval(
					ctx,
					approvalTarget(ctx, database),
					'database.extension_add',
					`install ${name}`,
					{ kind: 'extension', name, install: true }
				);
			if (!database.extensions.includes(name)) doExtension(ctx, database, name, true);
			return json(
				200,
				extensionsView(database).find((e) => e.name === name)
			);
		}
	],
	[
		'DELETE',
		'/v1/databases/:database/extensions/:extension',
		(ctx) => {
			const database = databaseOr404(ctx);
			const name = extensionParam(ctx);
			const decision = authorize(ctx, database, 'write', isProduction(ctx.db, database));
			if (database.status === 'deleting') fail(409, 'database_busy');
			if (!database.extensions.includes(name)) return empty();
			// Postgres refuses to drop an extension while columns use its types.
			if (extensionDependents(database, name).length > 0) fail(409, 'extension_in_use');
			if (decision === 'approval')
				return holdForApproval(
					ctx,
					approvalTarget(ctx, database),
					'database.extension_remove',
					`drop ${name}`,
					{ kind: 'extension', name, install: false }
				);
			doExtension(ctx, database, name, false);
			return empty();
		}
	],

	// ---------------------------------------------------------------- schema and SQL
	[
		'GET',
		'/v1/databases/:database/migrations',
		(ctx) => {
			const database = databaseOr404(ctx);
			authorize(ctx, database, 'read', false);
			return json(200, { data: migrationsView(database) });
		}
	],
	[
		'GET',
		'/v1/databases/:database/schema',
		(ctx) => {
			const database = databaseOr404(ctx);
			authorize(ctx, database, 'read', false);
			serving(database);
			touch(database);
			return json(200, schemaView(database));
		}
	],
	[
		'POST',
		'/v1/databases/:database/query',
		async (ctx) => {
			const database = databaseOr404(ctx);
			const { sql, read_only: readOnly = true, max_rows: maxRows = 500 } = ctx.body;
			const timeout = ctx.body.timeout_ms ?? 10_000;
			validate([
				['sql', typeof sql === 'string' && sql.trim().length > 0, 'required'],
				['sql', typeof sql !== 'string' || sql.length <= 102_400, 'too_long'],
				['read_only', typeof readOnly === 'boolean', 'invalid_format'],
				[
					'max_rows',
					Number.isInteger(maxRows) && (maxRows as number) >= 1 && (maxRows as number) <= 5000,
					'invalid_format'
				],
				[
					'timeout_ms',
					Number.isInteger(timeout) && (timeout as number) >= 100 && (timeout as number) <= 60_000,
					'invalid_format'
				]
			]);
			const statement = sql as string;
			const production = isProduction(ctx.db, database);
			const decision = authorize(ctx, database, readOnly ? 'use' : 'write', production);
			serving(database);
			if (decision === 'approval' && !useApproval(ctx, database, 'database.query')) {
				return holdForApproval(
					ctx,
					approvalTarget(ctx, database),
					'database.query',
					told(statement),
					{ kind: 'retry', sql: statement }
				);
			}
			const { woke } = touch(database);
			let outcome: ReturnType<typeof executeSql> | null = null;
			let error: SqlError | null = null;
			try {
				outcome = executeSql(statement, catalogWith(database), {
					readOnly: readOnly as boolean,
					maxRows: maxRows as number
				});
				if (outcome.sleepMs > (timeout as number)) {
					await delay(timeout as number);
					throw new SqlError('57014', 'canceling statement due to statement timeout');
				}
			} catch (caught) {
				if (!(caught instanceof SqlError)) throw caught;
				error = caught;
			}
			// Production console queries are audited with the statement; elsewhere only writes.
			if (production || !readOnly) {
				auditDatabase(ctx, database, 'database.query', {
					...(production ? { statement: statement.slice(0, 1000) } : {}),
					read_only: readOnly,
					...(error ? { sqlstate: error.sqlstate } : { command_tag: outcome!.command_tag })
				});
			}
			if (error) {
				throw new Problem(422, 'query_failed', undefined, {
					detail: error.message,
					sqlstate: error.sqlstate,
					...(error.position === null ? {} : { position: error.position })
				});
			}
			const result = outcome!;
			// The console's table form: the mock keeps what its statements made.
			if (!readOnly) recordStatement(database, statement);
			if (result.sleepMs > 0) await delay(result.sleepMs);
			return json(200, {
				columns: result.columns,
				rows: result.rows,
				row_count: result.row_count,
				truncated: result.truncated,
				command_tag: result.command_tag,
				duration_ms:
					2 + Math.round(result.rows.length / 40) + (woke ? TIMING.wake : 0) + result.sleepMs
			});
		}
	],

	// ---------------------------------------------------------------- temporary logins
	[
		'GET',
		'/v1/databases/:database/sessions',
		(ctx) => {
			const database = databaseOr404(ctx);
			authorize(ctx, database, 'read', false);
			const items = ctx.db.db_sessions
				.filter((s) => s.database_id === database.id && Date.parse(s.expires_at) > Date.now())
				.sort((a, b) => b.created_at.localeCompare(a.created_at))
				.map(({ id, username, role, created_by, created_at, expires_at }) => ({
					id,
					username,
					role,
					created_by,
					created_at,
					expires_at
				}));
			return json(200, { data: items });
		}
	],
	[
		'POST',
		'/v1/databases/:database/sessions',
		(ctx) => {
			const database = databaseOr404(ctx);
			const role = str(ctx.body, 'role') as DbRole;
			const ttl = ctx.body.ttl_s ?? 3600;
			validate([
				[
					'role',
					(DB_ROLES as readonly string[]).includes(role),
					role ? 'invalid_format' : 'required'
				],
				[
					'ttl_s',
					Number.isInteger(ttl) && (ttl as number) >= 60 && (ttl as number) <= 28_800,
					'invalid_format'
				]
			]);
			const seconds = ttl as number;
			const decision = authorize(
				ctx,
				database,
				role === 'readonly' ? 'use' : 'write',
				isProduction(ctx.db, database)
			);
			serving(database);
			if (decision === 'approval' && !useApproval(ctx, database, 'database.session')) {
				return holdForApproval(
					ctx,
					approvalTarget(ctx, database),
					'database.session',
					`${role} login for ${duration(seconds)}`,
					{ kind: 'retry' }
				);
			}
			touch(database);
			const created = Date.now();
			const session = {
				id: uuid(created),
				database_id: database.id,
				username: `${newLogin()}.${database.ref}`,
				role,
				created_by: actorOf(ctx.principal!),
				created_at: new Date(created).toISOString(),
				expires_at: new Date(created + seconds * 1000).toISOString()
			};
			ctx.db.db_sessions.push(session);
			auditDatabase(ctx, database, 'database.session_created', {
				role,
				ttl_s: seconds,
				username: session.username
			});
			const { database_id: _database, ...view } = session;
			void _database;
			return json(201, { ...view, password: newPassword() });
		}
	],
	[
		'DELETE',
		'/v1/databases/:database/sessions/:session',
		(ctx) => {
			const database = databaseOr404(ctx);
			authorize(ctx, database, 'use', false);
			const session = ctx.db.db_sessions.find(
				(s) => s.id === ctx.params.session && s.database_id === database.id
			);
			if (!session) return fail(404, 'not_found');
			ctx.db.db_sessions = ctx.db.db_sessions.filter((s) => s !== session);
			auditDatabase(ctx, database, 'database.session_revoked', {
				role: session.role,
				username: session.username
			});
			return empty();
		}
	],

	// ---------------------------------------------------------------- Workspace DB
	[
		'GET',
		'/v1/workspaces/:ws/database',
		(ctx) => {
			const ws = ctx.db.workspaces.find((w) => w.id === ctx.params.ws);
			if (!ws) return fail(404, 'not_found');
			authorize(ctx, { workspace_id: ws.id, kind: 'workspace' }, 'read', true);
			const database = workspaceDatabase(ctx.db, ws.id);
			if (!database) return fail(404, 'not_found');
			return json(200, databaseView(ctx.db, database));
		}
	],
	[
		'POST',
		'/v1/workspaces/:ws/database',
		(ctx) => {
			requireAccount(ctx);
			const ws = ctx.db.workspaces.find((w) => w.id === ctx.params.ws);
			if (!ws) return fail(404, 'not_found');
			authorize(ctx, { workspace_id: ws.id, kind: 'workspace' }, 'admin', true);
			if (workspaceDatabase(ctx.db, ws.id)) fail(409, 'database_exists');
			const database = createDatabase(ctx.db, {
				kind: 'workspace',
				workspace_id: ws.id,
				project_id: null,
				environment_id: null,
				catalog: 'workspace'
			});
			audit(ctx, ws.id, 'workspace_database.created', resourceOf(database), {
				metadata: { tier: database.tier }
			});
			return json(201, databaseView(ctx.db, database));
		}
	],
	[
		'GET',
		'/v1/workspaces/:ws/database/access',
		(ctx) => {
			const ws = ctx.db.workspaces.find((w) => w.id === ctx.params.ws);
			if (!ws) return fail(404, 'not_found');
			authorize(ctx, { workspace_id: ws.id, kind: 'workspace' }, 'read', true);
			const database = workspaceDatabase(ctx.db, ws.id);
			if (!database) return fail(404, 'not_found');
			const items = ctx.db.projects
				.filter((p) => p.workspace_id === ws.id)
				.sort((a, b) => a.name.localeCompare(b.name))
				.map((p) => accessView(ctx.db, database, p));
			return json(200, { data: items });
		}
	],
	[
		'PUT',
		'/v1/workspaces/:ws/database/access/:project',
		(ctx) => {
			requireAccount(ctx);
			const ws = ctx.db.workspaces.find((w) => w.id === ctx.params.ws);
			if (!ws) return fail(404, 'not_found');
			authorize(ctx, { workspace_id: ws.id, kind: 'workspace' }, 'admin', true);
			const database = workspaceDatabase(ctx.db, ws.id);
			const project = ctx.db.projects.find(
				(p) => p.id === ctx.params.project && p.workspace_id === ws.id
			);
			if (!database || !project) return fail(404, 'not_found');
			const grants = checkGrants(ctx.body.grants, database);
			database.access[project.id] = grants;
			audit(ctx, ws.id, 'workspace_database.access_updated', resourceOf(database), {
				project_id: project.id,
				metadata: {
					project: project.name,
					grants: grants.map((g) => `${g.table}: ${g.privileges.join(', ')}`)
				}
			});
			return json(200, accessView(ctx.db, database, project));
		}
	],

	// ---------------------------------------------------------------- operators
	[
		'GET',
		'/v1/admin/databases',
		(ctx) => {
			requireOperator(ctx);
			const q = ctx.url.searchParams;
			const nodeId = q.get('node_id');
			const tier = q.get('tier');
			const status = q.get('status');
			validate([
				['tier', !tier || (DATABASE_TIERS as readonly string[]).includes(tier), 'invalid_format'],
				[
					'status',
					!status || (DATABASE_STATUSES as readonly string[]).includes(status),
					'invalid_format'
				]
			]);
			const items = ctx.db.databases
				.filter((d) => !nodeId || d.instance?.node_id === nodeId || d.next?.node_id === nodeId)
				.filter((d) => !tier || d.tier === tier)
				.filter((d) => !status || d.status === status)
				.map((d) => adminDatabaseView(ctx.db, d))
				.sort(
					(a, b) =>
						a.workspace_name.localeCompare(b.workspace_name) ||
						(a.project_name ?? '').localeCompare(b.project_name ?? '') ||
						(a.environment_name === 'production' ? 0 : 1) -
							(b.environment_name === 'production' ? 0 : 1) ||
						(a.environment_name ?? '').localeCompare(b.environment_name ?? '')
				);
			const page = paginate(ctx, items);
			return json(200, { data: page.data, next_cursor: page.next_cursor });
		}
	],
	[
		'GET',
		'/v1/admin/databases/:database',
		(ctx) => {
			requireOperator(ctx);
			const database = ctx.db.databases.find((d) => d.id === ctx.params.database);
			if (!database) return fail(404, 'not_found');
			return json(200, adminDatabaseView(ctx.db, database));
		}
	],
	[
		'PATCH',
		'/v1/admin/databases/:database',
		(ctx) => {
			requireOperator(ctx);
			const database = ctx.db.databases.find((d) => d.id === ctx.params.database);
			if (!database) return fail(404, 'not_found');
			const { tier, memory_bytes: memory, sleep_after_s: sleep } = ctx.body;
			validate([
				[
					'tier',
					tier === undefined || (DATABASE_TIERS as readonly unknown[]).includes(tier),
					'invalid_format'
				],
				[
					'memory_bytes',
					memory === undefined ||
						(Number.isInteger(memory) &&
							(memory as number) >= 134_217_728 &&
							(memory as number) <= 34_359_738_368),
					'invalid_format'
				],
				[
					'sleep_after_s',
					sleep === undefined ||
						sleep === null ||
						(Number.isInteger(sleep) && (sleep as number) >= 60 && (sleep as number) <= 86_400),
					'invalid_format'
				]
			]);
			const newTier = tier as DatabaseTier | undefined;
			const changesTier = newTier !== undefined && newTier !== database.tier;
			if (
				(changesTier || memory !== undefined) &&
				(BUSY as readonly string[]).includes(database.status)
			)
				fail(409, 'database_busy');
			if (changesTier) {
				const resized = { ...database };
				applyTier(resized, newTier);
				if (typeof memory === 'number') resized.memory_bytes = memory;
				const node = candidateNodes(ctx.db, resized, Date.now()).find(
					(n) => n.pool !== 'system' && n.id !== database.instance?.node_id
				);
				if (!node) return fail(409, 'conflict');
				const from = database.tier;
				applyTier(database, newTier);
				if (typeof memory === 'number') database.memory_bytes = memory;
				startMove(ctx.db, database, node);
				audit(ctx, null, 'database.tier_changed', resourceOf(database), {
					project_id: database.project_id,
					metadata: { from, to: newTier, node: node.hostname }
				});
			} else if (typeof memory === 'number' && memory !== database.memory_bytes) {
				const from = database.memory_bytes;
				database.memory_bytes = memory;
				audit(ctx, null, 'database.settings_updated', resourceOf(database), {
					project_id: database.project_id,
					metadata: { memory_bytes: { from, to: memory } }
				});
			}
			if (sleep !== undefined && sleep !== database.sleep_after_s) {
				const from = database.sleep_after_s;
				database.sleep_after_s = sleep as number | null;
				audit(ctx, null, 'database.settings_updated', resourceOf(database), {
					project_id: database.project_id,
					metadata: { sleep_after_s: { from, to: sleep } }
				});
			}
			return json(200, adminDatabaseView(ctx.db, database));
		}
	],
	[
		'POST',
		'/v1/admin/databases/:database/maintenance',
		(ctx) => {
			requireOperator(ctx);
			const database = ctx.db.databases.find((d) => d.id === ctx.params.database);
			if (!database) return fail(404, 'not_found');
			const kind = ctx.body.kind;
			const urgent = ctx.body.urgent ?? false;
			const reason = typeof ctx.body.reason === 'string' ? ctx.body.reason.trim() : '';
			validate([
				['kind', kind === 'image_update' || kind === 'restart', 'invalid_format'],
				['urgent', typeof urgent === 'boolean', 'invalid_format'],
				['reason', !urgent || reason.length > 0, 'required']
			]);
			if (database.maintenance || (BUSY as readonly string[]).includes(database.status)) {
				fail(409, 'database_busy');
			}
			const now = Date.now();
			database.maintenance = {
				kind: kind as 'image_update' | 'restart',
				reason,
				starts_at: new Date(
					urgent ? now : nextWindowStart(database.maintenance_window, now)
				).toISOString(),
				urgent: urgent as boolean,
				started: urgent as boolean
			};
			auditDatabase(
				ctx,
				database,
				urgent ? 'database.maintenance_urgent' : 'database.maintenance_scheduled',
				{ ...database.maintenance }
			);
			return json(200, adminDatabaseView(ctx.db, database));
		}
	],
	[
		'DELETE',
		'/v1/admin/databases/:database/maintenance',
		(ctx) => {
			requireOperator(ctx);
			const database = ctx.db.databases.find((d) => d.id === ctx.params.database);
			if (!database) return fail(404, 'not_found');
			if (!database.maintenance || database.maintenance.started) fail(409, 'conflict');
			auditDatabase(ctx, database, 'database.maintenance_canceled', {
				kind: database.maintenance?.kind
			});
			database.maintenance = null;
			return json(200, adminDatabaseView(ctx.db, database));
		}
	],
	[
		'POST',
		'/v1/admin/databases/:database/move',
		(ctx) => {
			requireOperator(ctx);
			const database = ctx.db.databases.find((d) => d.id === ctx.params.database);
			if (!database) return fail(404, 'not_found');
			const nodeId = ctx.body.node_id ?? null;
			const force = ctx.body.force ?? false;
			validate([
				['node_id', nodeId === null || typeof nodeId === 'string', 'invalid_format'],
				['force', typeof force === 'boolean', 'invalid_format']
			]);
			if ((BUSY as readonly string[]).includes(database.status)) fail(409, 'database_busy');
			const now = Date.now();
			// Moving off a silent server restores the latest backup and WAL: only when asked to.
			if (onDownNode(ctx.db, database, now) && !force) fail(409, 'conflict');
			const current = database.instance?.node_id ?? null;
			const candidates = candidateNodes(ctx.db, database, now).filter(
				(n) => n.pool !== 'system' && n.id !== current
			);
			// A named server must be another database server of this tier that can take it now.
			const node =
				nodeId === null
					? candidates.at(0)
					: candidates.find((n) => n.id === nodeId && n.status !== 'removed');
			if (!node) return fail(409, 'conflict');
			const from = ctx.db.nodes.find((n) => n.id === current)?.hostname ?? null;
			startMove(ctx.db, database, node, now);
			audit(ctx, null, 'database.moved', resourceOf(database), {
				project_id: database.project_id,
				metadata: { from, to: node.hostname, force: force }
			});
			return json(200, adminDatabaseView(ctx.db, database));
		}
	]
];
