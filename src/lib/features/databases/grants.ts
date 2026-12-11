// Workspace DB grants: which `shared` tables a project's role may use, and how. Validated here so a
// mistake is caught next to the row, before the request.
import type { GrantPrivilege, WorkspaceDatabaseGrant } from '#lib/api/types.js';
import { GRANT_PRIVILEGES } from './constants';

export type GrantRow = { id: number; table: string; privileges: GrantPrivilege[] };
export type GrantRowError = {
	table?: 'invalid' | 'duplicate' | 'required';
	privileges?: 'required';
};

/** Unquoted Postgres names as the platform creates them: lowercase, digits, underscores, ≤ 63. */
export const TABLE_NAME = /^[a-z_][a-z0-9_]{0,62}$/;

export function checkGrants(rows: readonly GrantRow[]): Map<number, GrantRowError> {
	const errors = new Map<number, GrantRowError>();
	const seen = new Set<string>();
	for (const row of rows) {
		const table = row.table.trim();
		const error: GrantRowError = {};
		if (!table) error.table = 'required';
		else if (!TABLE_NAME.test(table)) error.table = 'invalid';
		else if (seen.has(table)) error.table = 'duplicate';
		seen.add(table);
		if (row.privileges.length === 0) error.privileges = 'required';
		if (error.table || error.privileges) errors.set(row.id, error);
	}
	return errors;
}

/** Rows as the API wants them: trimmed, privileges in a stable order. */
export function toGrants(rows: readonly GrantRow[]): WorkspaceDatabaseGrant[] {
	return rows.map((row) => ({
		schema: 'shared',
		table: row.table.trim(),
		privileges: GRANT_PRIVILEGES.filter((p) => row.privileges.includes(p))
	}));
}

/** "orders (select, insert)", for the access table. */
export function grantSummary(grant: WorkspaceDatabaseGrant): string {
	return `${grant.table} (${GRANT_PRIVILEGES.filter((p) => grant.privileges.includes(p)).join(', ')})`;
}
