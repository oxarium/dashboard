// Contract enumerations the database screens list. Kept out of #lib/api/types.js so that the app
// shell, which imports that module, does not carry them.
import type {
	DatabaseStatus,
	DatabaseTier,
	DbRole,
	ExtensionName,
	GrantPrivilege
} from '#lib/api/types.js';

export const DATABASE_STATUSES = [
	'provisioning',
	'ready',
	'sleeping',
	'restoring',
	'moving',
	'failed',
	'deleting'
] as const satisfies readonly DatabaseStatus[];

export const DATABASE_TIERS = ['free', 'paid'] as const satisfies readonly DatabaseTier[];

/** Extensions a tenant may turn on (DB-11), in the order the dashboard lists them. */
export const EXTENSIONS = [
	'vector',
	'pg_stat_statements',
	'pgcrypto',
	'citext',
	'pg_trgm'
] as const satisfies readonly ExtensionName[];

export const DB_ROLES = ['readonly', 'app', 'migration'] as const satisfies readonly DbRole[];

export const GRANT_PRIVILEGES = [
	'select',
	'insert',
	'update',
	'delete'
] as const satisfies readonly GrantPrivilege[];
