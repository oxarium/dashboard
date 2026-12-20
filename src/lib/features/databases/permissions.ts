// What a role may do with a database (contract/database.md, "Permissions and approvals"), and
// whether the database's state allows it right now. The API decides; the UI hides or disables
// what would be refused and says why, in one short sentence, on hover and to screen readers.
import type { Database, DatabaseStatus, Role } from '#lib/api/types.js';
import { hasRole } from '#lib/api/types.js';
import { m } from '#lib/paraglide/messages.js';
import { canRestoreFrom, isQueryable } from './status';

export type DbAction =
	| 'view'
	| 'query_read'
	| 'session_readonly'
	| 'create'
	| 'query_write'
	| 'session_write'
	| 'restore'
	| 'rotate'
	| 'extension'
	| 'backup'
	| 'settings'
	| 'delete'
	| 'workspace_create'
	| 'workspace_access'
	| 'reveal';

export type Gate = { allowed: true; reason?: undefined } | { allowed: false; reason: string };

const ALLOWED: Gate = { allowed: true };

/** Lowest role per action, outside production and on production. */
const MIN_ROLE: Record<DbAction, readonly [base: Role, production: Role]> = {
	view: ['viewer', 'viewer'],
	query_read: ['developer', 'developer'],
	session_readonly: ['developer', 'developer'],
	create: ['developer', 'admin'],
	query_write: ['developer', 'admin'],
	session_write: ['developer', 'admin'],
	restore: ['developer', 'admin'],
	rotate: ['developer', 'admin'],
	extension: ['developer', 'admin'],
	backup: ['developer', 'admin'],
	settings: ['admin', 'admin'],
	delete: ['admin', 'admin'],
	workspace_create: ['admin', 'admin'],
	workspace_access: ['admin', 'admin'],
	reveal: ['admin', 'admin']
};

/** The role check alone. `production`: the environment is production, or it is the Workspace DB. */
export function roleGate(role: Role | undefined, action: DbAction, production: boolean): Gate {
	const [base, onProduction] = MIN_ROLE[action];
	const min = production ? onProduction : base;
	if (hasRole(role, min)) return ALLOWED;
	if (min === 'developer') return { allowed: false, reason: m.role_needs_developer() };
	if (production && base !== onProduction) {
		return { allowed: false, reason: m.db_needs_admin_production() };
	}
	return { allowed: false, reason: m.role_needs_admin() };
}

/** Whether the database's current state allows the action (restoring and moving lock changes). */
export function statusGate(status: DatabaseStatus, action: DbAction): Gate {
	// A password lives in the control plane: it can be read whatever the database is doing.
	if (
		action === 'view' ||
		action === 'create' ||
		action === 'workspace_create' ||
		action === 'reveal'
	)
		return ALLOWED;
	if (status === 'deleting') return { allowed: false, reason: m.db_locked_deleting() };
	if (status === 'restoring') return { allowed: false, reason: m.db_locked_restoring() };
	if (status === 'moving') return { allowed: false, reason: m.db_locked_moving() };
	if (status === 'provisioning') return { allowed: false, reason: m.db_locked_provisioning() };
	if (action === 'delete' || action === 'workspace_access') return ALLOWED;
	if (action === 'restore') {
		return canRestoreFrom(status) ? ALLOWED : { allowed: false, reason: m.db_locked_failed() };
	}
	return isQueryable(status) ? ALLOWED : { allowed: false, reason: m.db_locked_failed() };
}

/** Treated as production for the stricter rules: production environments and the Workspace DB. */
export function isProductionDatabase(
	db: Pick<Database, 'kind'>,
	environmentKind: 'production' | 'preview' | undefined
): boolean {
	return db.kind === 'workspace' || environmentKind === 'production';
}

/** Role first (a missing role is the more useful answer), then state. */
export function gate(
	role: Role | undefined,
	action: DbAction,
	db: Pick<Database, 'status'>,
	production: boolean
): Gate {
	const byRole = roleGate(role, action, production);
	return byRole.allowed ? statusGate(db.status, action) : byRole;
}
