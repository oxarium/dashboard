import { runQuery } from '#lib/features/databases/api.js';

/**
 * Runs the console's own statements one by one, as writes. A change held for approval (production)
 * stops there: the rest waits for the same decision.
 */
export async function runStatements(
	databaseId: string,
	statements: string[]
): Promise<'applied' | 'pending'> {
	for (const sql of statements) {
		const change = await runQuery(databaseId, {
			sql,
			read_only: false,
			max_rows: 1,
			timeout_ms: 30_000
		});
		if (change.kind === 'pending') return 'pending';
	}
	return 'applied';
}

/** A Postgres identifier as typed in the form: quoted when it is not plain lower case. */
export function ident(name: string): string {
	return /^[a-z_][a-z0-9_]*$/.test(name) ? name : `"${name.replace(/"/g, '""')}"`;
}
