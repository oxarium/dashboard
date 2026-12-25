// Databases (iteration 3): project and Workspace DBs, console, backups, logins; operators' view
// under /v1/admin/databases. Writes by people never need approval, but every write still handles
// `202` (held for approval) because the same endpoints serve tokens.
import { ApiError, api, draftApi, unwrap, unwrapWithStatus } from '#lib/api/client.js';
import { addErrorCopy, hasCode } from '#lib/api/errors.js';
import { m } from '#lib/paraglide/messages.js';
import { dbKeys, type DatabaseFilters } from './keys';
import type {
	AdminDatabase,
	AdminUpdateDatabaseRequest,
	Approval,
	Database,
	DatabaseMetrics,
	DbRole,
	DbSessionCreated,
	Extension,
	ExtensionName,
	MaintenanceWindow,
	MetricsRange,
	MoveDatabaseRequest,
	QueryRequest,
	QueryResult,
	RestoreTarget,
	RevealCredentialsRequest,
	RevealedCredentials,
	WorkspaceDatabaseAccess,
	WorkspaceDatabaseGrant
} from '#lib/api/types.js';
import { queryClient } from '#lib/api/query-client.js';
import { documentVisible } from '#lib/features/fleet/live.js';
import { infiniteQueryOptions, queryOptions } from '@tanstack/svelte-query';
import { ownFirst } from './schemas';
import { isTransitional } from './status';

// What only a database can answer with.
addErrorCopy({
	database_exists: m.error_database_exists,
	query_failed: m.error_query_failed,
	extension_not_allowed: m.error_extension_not_allowed,
	extension_in_use: m.error_extension_in_use,
	restore_target_out_of_range: m.error_restore_target_out_of_range,
	// An operator's move to a node of another architecture (database.md): data files are not portable.
	restore_arch_mismatch: m.error_restore_arch_mismatch
});
// A self-hosted server's memory change that the server has no room for (422 on memory_bytes).
addErrorCopy({}, { does_not_fit: () => m.field_does_not_fit() });

/** Status is polled every 5 s while it is changing and the tab is visible; otherwise not at all. */
export const POLL_MS = 5_000;

type WithStatus = { state: { data?: Pick<Database, 'status'> | null | undefined } };

function pollWhileTransitional() {
	return {
		refetchInterval: (query: WithStatus): number | false =>
			documentVisible() && isTransitional(query.state.data?.status) ? POLL_MS : false,
		refetchIntervalInBackground: false,
		refetchOnWindowFocus: true
	} as const;
}

const dbPath = (databaseId: string) => ({ params: { path: { database_id: databaseId } } });

// ------------------------------------------------------------------------------ queries

export const projectDatabasesQuery = (projectId: string) =>
	queryOptions({
		queryKey: dbKeys.projectDatabases(projectId),
		queryFn: async () =>
			(
				await unwrap(
					api.GET('/v1/projects/{project_id}/databases', {
						params: { path: { project_id: projectId } }
					})
				)
			).data,
		refetchInterval: (query): number | false =>
			documentVisible() && (query.state.data ?? []).some((db) => isTransitional(db.status))
				? POLL_MS
				: false,
		refetchIntervalInBackground: false
	});

export const databaseQuery = (databaseId: string) =>
	queryOptions({
		queryKey: dbKeys.database(databaseId),
		queryFn: () => unwrap(api.GET('/v1/databases/{database_id}', dbPath(databaseId))),
		...pollWhileTransitional()
	});

/** The Workspace DB, or null when it has not been created (404). */
export const workspaceDatabaseQuery = (workspaceId: string) =>
	queryOptions({
		queryKey: dbKeys.workspaceDatabase(workspaceId),
		queryFn: async (): Promise<Database | null> => {
			try {
				return await unwrap(
					api.GET('/v1/workspaces/{workspace_id}/database', {
						params: { path: { workspace_id: workspaceId } }
					})
				);
			} catch (error) {
				if (hasCode(error, 'not_found')) return null;
				throw error;
			}
		},
		...pollWhileTransitional()
	});

/** The migration files applied so far (rows of `_platform.migrations`), oldest first. */
export const migrationsQuery = (databaseId: string) =>
	queryOptions({
		queryKey: dbKeys.migrations(databaseId),
		queryFn: async () =>
			(await unwrap(api.GET('/v1/databases/{database_id}/migrations', dbPath(databaseId)))).data
	});

export const backupsQuery = (databaseId: string) =>
	queryOptions({
		queryKey: dbKeys.backups(databaseId),
		queryFn: () => unwrap(api.GET('/v1/databases/{database_id}/backups', dbPath(databaseId)))
	});

/** What changed the database's behaviour in a range (#34), oldest first, at most 500. */
/** CPU, memory, connections, transactions, wakes and size with states and annotations (OB-01). */
export const metricsQuery = (databaseId: string, range: MetricsRange) =>
	queryOptions({
		queryKey: dbKeys.metrics(databaseId, range),
		queryFn: (): Promise<DatabaseMetrics> =>
			unwrap(
				draftApi.GET('/v1/databases/{database_id}/metrics', {
					params: { path: { database_id: databaseId }, query: { range } }
				})
			),
		staleTime: 30_000,
		refetchInterval: range === '1h' ? 60_000 : false
	});

export const extensionsQuery = (databaseId: string) =>
	queryOptions({
		queryKey: dbKeys.extensions(databaseId),
		queryFn: async () =>
			(await unwrap(api.GET('/v1/databases/{database_id}/extensions', dbPath(databaseId)))).data
	});

export const schemaQuery = (databaseId: string) =>
	queryOptions({
		queryKey: dbKeys.schema(databaseId),
		queryFn: async () =>
			ownFirst(
				(await unwrap(api.GET('/v1/databases/{database_id}/schema', dbPath(databaseId)))).schemas
			),
		staleTime: 60_000
	});

export const sessionsQuery = (databaseId: string) =>
	queryOptions({
		queryKey: dbKeys.sessions(databaseId),
		queryFn: async () =>
			(await unwrap(api.GET('/v1/databases/{database_id}/sessions', dbPath(databaseId)))).data
	});

/** One page of the table viewer: generated, read-only SQL (see sql.ts). */
export const rowsQuery = (databaseId: string, sql: string, maxRows: number) =>
	queryOptions({
		queryKey: dbKeys.rows(databaseId, sql),
		queryFn: async () => {
			const change = await runQuery(databaseId, {
				sql,
				read_only: true,
				max_rows: maxRows,
				timeout_ms: 10_000
			});
			// Read-only statements never wait for approval; treat anything else as a failure.
			if (change.kind !== 'applied') throw new ApiError({ status: 202, code: 'unknown' });
			return change.value;
		},
		staleTime: 30_000,
		gcTime: 60_000,
		retry: false
	});

export const workspaceAccessQuery = (workspaceId: string) =>
	queryOptions({
		queryKey: dbKeys.workspaceDatabaseAccess(workspaceId),
		queryFn: async () =>
			(
				await unwrap(
					api.GET('/v1/workspaces/{workspace_id}/database/access', {
						params: { path: { workspace_id: workspaceId } }
					})
				)
			).data
	});

export const adminDatabasesQuery = (filters: DatabaseFilters = {}) =>
	infiniteQueryOptions({
		queryKey: dbKeys.adminDatabases(filters),
		queryFn: ({ pageParam }) =>
			unwrap(
				api.GET('/v1/admin/databases', {
					params: {
						query: {
							limit: 50,
							...(filters.nodeId ? { node_id: filters.nodeId } : {}),
							...(filters.tier ? { tier: filters.tier } : {}),
							...(filters.status ? { status: filters.status } : {}),
							...(pageParam ? { cursor: pageParam } : {})
						}
					}
				})
			),
		initialPageParam: '',
		getNextPageParam: (last) => last.next_cursor ?? undefined,
		refetchInterval: (query): number | false =>
			documentVisible() &&
			(query.state.data?.pages ?? []).some((page) =>
				page.data.some((db) => isTransitional(db.status))
			)
				? POLL_MS
				: false,
		refetchIntervalInBackground: false
	});

export const adminDatabaseQuery = (databaseId: string) =>
	queryOptions({
		queryKey: dbKeys.adminDatabase(databaseId),
		queryFn: (): Promise<AdminDatabase> =>
			unwrap(api.GET('/v1/admin/databases/{database_id}', dbPath(databaseId))),
		...pollWhileTransitional()
	});

// ---------------------------------------------------------------------------- changes

/** A write either took effect or waits for an owner/admin to approve it (202). */
export type Change<T> = { kind: 'applied'; value: T } | { kind: 'pending'; approval: Approval };

async function change<T>(
	call: Promise<{ data?: unknown; error?: unknown; response: Response }>
): Promise<Change<T>> {
	const { status, data } = await unwrapWithStatus(call);
	return status === 202
		? { kind: 'pending', approval: data as Approval }
		: { kind: 'applied', value: data as T };
}

const approvalHeader = (approvalId?: string) =>
	approvalId ? { 'X-Approval-Id': approvalId } : undefined;

export const createDatabase = (environmentId: string): Promise<Change<Database>> =>
	change<Database>(
		api.POST('/v1/environments/{environment_id}/database', {
			params: { path: { environment_id: environmentId } }
		})
	);

export const createWorkspaceDatabase = (workspaceId: string): Promise<Database> =>
	unwrap(
		api.POST('/v1/workspaces/{workspace_id}/database', {
			params: { path: { workspace_id: workspaceId } }
		})
	);

export const updateDatabase = (databaseId: string, statementTimeoutMs: number): Promise<Database> =>
	unwrap(
		api.PATCH('/v1/databases/{database_id}', {
			...dbPath(databaseId),
			body: { statement_timeout_ms: statementTimeoutMs }
		})
	);

/**
 * Self-hosted servers: an operator's memory limit and idle sleep (`null`: never). The server
 * checks its room for the memory first (`422 does_not_fit`); a new memory restarts the database
 * in place, a new sleep does not.
 */
export const sizeDatabase = (
	databaseId: string,
	body: { memory_bytes?: number; sleep_after_s?: number | null }
): Promise<Database> =>
	unwrap(
		draftApi.PATCH('/v1/databases/{database_id}', { ...dbPath(databaseId), body })
	) as Promise<Database>;

/**
 * The hour a week planned restarts and image updates may start in (#35); null clears it. The
 * draft's status also has `archived` (#44), which the released types do not know yet: cast.
 */
export const setMaintenanceWindow = (
	databaseId: string,
	window: MaintenanceWindow | null
): Promise<Database> =>
	unwrap(
		draftApi.PATCH('/v1/databases/{database_id}', {
			...dbPath(databaseId),
			body: { maintenance_window: window }
		})
	) as Promise<Database>;

export async function deleteDatabase(databaseId: string, confirmName: string): Promise<void> {
	await unwrap(
		api.DELETE('/v1/databases/{database_id}', {
			...dbPath(databaseId),
			body: { confirm_name: confirmName }
		})
	);
}

export const backupNow = (databaseId: string): Promise<Change<undefined>> =>
	change<undefined>(api.POST('/v1/databases/{database_id}/backups', dbPath(databaseId)));

/**
 * Restores into a new database in a new preview environment of the same project (#30): the
 * source keeps running, nothing is lost. Answers the new database (201) or an approval.
 */
export const restoreIntoNew = (
	databaseId: string,
	target: RestoreTarget,
	environmentName?: string
): Promise<Change<Database>> =>
	change<Database>(
		draftApi.POST('/v1/databases/{database_id}/restore', {
			...dbPath(databaseId),
			body: { target, ...(environmentName ? { environment_name: environmentName } : {}) }
		})
	);

/** Replaces this database's data with its data at `target`: later writes are lost. */
export const restoreInPlace = (
	databaseId: string,
	target: RestoreTarget,
	confirmName: string
): Promise<Change<Database>> =>
	change<Database>(
		draftApi.POST('/v1/databases/{database_id}/restore/in-place', {
			...dbPath(databaseId),
			body: { target, confirm_name: confirmName }
		})
	);

/** The environment a restore into a new database creates when it is not named. */
export const defaultRestoreEnvironment = (ref: string) => `restore-${ref.slice(0, 8)}`;

/**
 * Pauses a project database now (database.md "Archive on request"): it is archived, and
 * nothing connects until it is resumed. On Free this frees one of the account's two running
 * projects.
 */
export const archiveDatabase = (databaseId: string) =>
	unwrap(draftApi.POST('/v1/databases/{database_id}/archive', dbPath(databaseId)));

/** Resumes a paused database from its latest backup; on Free `409 free_active_limit`. */
export const unarchiveDatabase = (databaseId: string) =>
	unwrap(draftApi.POST('/v1/databases/{database_id}/unarchive', dbPath(databaseId)));

/**
 * A new password for `role`. Without `immediately` the old one works until the app has restarted
 * with the new one (24 h at most); with it, the old one and its connections end now (it leaked).
 */
export const rotateCredentials = (
	databaseId: string,
	role: 'app' | 'migration',
	immediately = false
): Promise<Change<undefined>> =>
	change<undefined>(
		draftApi.POST('/v1/databases/{database_id}/credentials/rotate', {
			...dbPath(databaseId),
			body: { role, immediately }
		})
	);

/** A new password for the project's preview login on the Workspace DB; its previews restart. */
export const rotatePreviewLogin = (projectId: string, immediately = false): Promise<void> =>
	unwrap(
		draftApi.POST('/v1/projects/{project_id}/workspace-database/rotate-preview', {
			params: { path: { project_id: projectId } },
			body: { immediately }
		})
	).then(() => undefined);

/**
 * The password and URL of one user: `role`, or on the Workspace DB `project_id`. Admin+ only,
 * audited, rate-limited; the only call that returns a password, so nothing caches it.
 */
export const revealCredentials = (
	databaseId: string,
	body: RevealCredentialsRequest
): Promise<RevealedCredentials> =>
	unwrap(
		draftApi.POST('/v1/databases/{database_id}/connection/reveal', { ...dbPath(databaseId), body })
	);

const extensionPath = (databaseId: string, name: ExtensionName) => ({
	params: { path: { database_id: databaseId, extension: name } }
});

export const installExtension = (
	databaseId: string,
	name: ExtensionName
): Promise<Change<Extension>> =>
	change<Extension>(
		api.PUT('/v1/databases/{database_id}/extensions/{extension}', extensionPath(databaseId, name))
	);

export const dropExtension = (
	databaseId: string,
	name: ExtensionName
): Promise<Change<undefined>> =>
	change<undefined>(
		api.DELETE(
			'/v1/databases/{database_id}/extensions/{extension}',
			extensionPath(databaseId, name)
		)
	);

export const runQuery = (
	databaseId: string,
	body: QueryRequest,
	approvalId?: string
): Promise<Change<QueryResult>> =>
	change<QueryResult>(
		api.POST('/v1/databases/{database_id}/query', {
			params: { path: { database_id: databaseId }, header: approvalHeader(approvalId) },
			body
		})
	);

export const createSession = (
	databaseId: string,
	role: DbRole,
	ttlSeconds: number
): Promise<Change<DbSessionCreated>> =>
	change<DbSessionCreated>(
		api.POST('/v1/databases/{database_id}/sessions', {
			...dbPath(databaseId),
			body: { role, ttl_s: ttlSeconds }
		})
	);

export async function revokeSession(databaseId: string, sessionId: string): Promise<void> {
	await unwrap(
		api.DELETE('/v1/databases/{database_id}/sessions/{db_session_id}', {
			params: { path: { database_id: databaseId, db_session_id: sessionId } }
		})
	);
}

export const putWorkspaceAccess = (
	workspaceId: string,
	projectId: string,
	grants: WorkspaceDatabaseGrant[]
): Promise<WorkspaceDatabaseAccess> =>
	unwrap(
		api.PUT('/v1/workspaces/{workspace_id}/database/access/{project_id}', {
			params: { path: { workspace_id: workspaceId, project_id: projectId } },
			body: { grants }
		})
	);

export const adminUpdateDatabase = (
	databaseId: string,
	body: AdminUpdateDatabaseRequest
): Promise<AdminDatabase> =>
	unwrap(api.PATCH('/v1/admin/databases/{database_id}', { ...dbPath(databaseId), body }));

export const moveDatabase = (
	databaseId: string,
	body: MoveDatabaseRequest
): Promise<AdminDatabase> =>
	unwrap(api.POST('/v1/admin/databases/{database_id}/move', { ...dbPath(databaseId), body }));

/** Cancels planned maintenance that has not started (operators, #35). */
export const cancelMaintenance = (databaseId: string): Promise<AdminDatabase> =>
	unwrap(
		draftApi.DELETE('/v1/admin/databases/{database_id}/maintenance', dbPath(databaseId))
	) as Promise<AdminDatabase>;

/** Puts a database the API just returned into every cache that shows it. */
export function applyDatabase(db: Database): void {
	queryClient.setQueryData(dbKeys.database(db.id), db);
	if (db.project_id) {
		queryClient.setQueryData<Database[]>(dbKeys.projectDatabases(db.project_id), (list) => {
			if (!list) return list;
			return list.some((item) => item.id === db.id)
				? list.map((item) => (item.id === db.id ? db : item))
				: [...list, db];
		});
	} else {
		queryClient.setQueryData(dbKeys.workspaceDatabase(db.workspace_id), db);
	}
}

/** After a change: the database, its lists and its project's list are refetched once. */
export async function refreshDatabase(db: Pick<Database, 'id' | 'project_id' | 'workspace_id'>) {
	await Promise.all([
		queryClient.invalidateQueries({ queryKey: dbKeys.database(db.id) }),
		db.project_id
			? queryClient.invalidateQueries({ queryKey: dbKeys.projectDatabases(db.project_id) })
			: queryClient.invalidateQueries({ queryKey: dbKeys.workspaceDatabase(db.workspace_id) })
	]);
}
