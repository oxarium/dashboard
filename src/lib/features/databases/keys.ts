import type { DatabaseStatus, DatabaseTier, MetricsRange } from '#lib/api/types.js';

export type DatabaseFilters = { nodeId?: string; tier?: DatabaseTier; status?: DatabaseStatus };

/**
 * Query keys for databases, in the same hierarchy as `#lib/api/keys.js` (invalidating a project,
 * a workspace or ['fleet'] refreshes these too). Separate so the app shell does not carry them.
 * Everything about one database lives under ['database', id].
 */
export const dbKeys = {
	projectDatabases: (projectId: string) => ['project', projectId, 'databases'] as const,
	database: (databaseId: string) => ['database', databaseId] as const,
	backups: (databaseId: string) => ['database', databaseId, 'backups'] as const,
	extensions: (databaseId: string) => ['database', databaseId, 'extensions'] as const,
	schema: (databaseId: string) => ['database', databaseId, 'schema'] as const,
	migrations: (databaseId: string) => ['database', databaseId, 'migrations'] as const,
	sessions: (databaseId: string) => ['database', databaseId, 'sessions'] as const,
	annotations: (databaseId: string, range: MetricsRange) =>
		['database', databaseId, 'annotations', range] as const,
	rows: (databaseId: string, sql: string) => ['database', databaseId, 'rows', sql] as const,
	workspaceDatabase: (workspaceId: string) => ['workspace', workspaceId, 'database'] as const,
	workspaceDatabaseAccess: (workspaceId: string) =>
		['workspace', workspaceId, 'database', 'access'] as const,
	// Servers area: under ['fleet'], refreshed with the rest of it.
	adminDatabases: (filters: DatabaseFilters) => ['fleet', 'databases', filters] as const,
	adminDatabasesAll: ['fleet', 'databases'] as const,
	adminDatabase: (databaseId: string) => ['fleet', 'database', databaseId] as const
};
