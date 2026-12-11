// One sentence of our own for common SQLSTATEs (what to do), shown above the database's message.
import { m } from '#lib/paraglide/messages.js';

const BY_CODE: Record<string, () => string> = {
	'42601': m.sql_error_syntax,
	'42P01': m.sql_error_undefined_table,
	'42703': m.sql_error_undefined_column,
	'42883': m.sql_error_undefined_function,
	'25006': m.sql_error_read_only,
	'42501': m.sql_error_privilege,
	'57014': m.sql_error_timeout,
	'22012': m.sql_error_division_by_zero,
	'23505': m.sql_error_unique,
	'23503': m.sql_error_foreign_key,
	'23502': m.sql_error_not_null,
	'22P02': m.sql_error_invalid_value,
	'40P01': m.sql_error_deadlock,
	'53300': m.sql_error_too_many_connections
};

/** Our sentence for a SQLSTATE; connection failures (class 08) share one; anything else is generic. */
export function sqlErrorText(sqlstate: string | undefined): string {
	if (sqlstate && BY_CODE[sqlstate]) return BY_CODE[sqlstate]();
	if (sqlstate?.startsWith('08')) return m.sql_error_connection();
	return m.sql_error_generic();
}

export const KNOWN_SQLSTATES = Object.keys(BY_CODE);

/**
 * Postgres counts characters (code points) from 1; JavaScript strings count UTF-16 units from 0.
 * Returns the string offset of a reported position, clamped to the text.
 */
export function positionToOffset(text: string, position: number): number {
	let offset = 0;
	let count = 1;
	for (const char of text) {
		if (count >= position) break;
		offset += char.length;
		count++;
	}
	return offset;
}

/** Reported position → 1-based line and column, for "line 3, column 7". */
export function lineColumn(text: string, position: number): { line: number; column: number } {
	const lines = text.slice(0, positionToOffset(text, position)).split('\n');
	return { line: lines.length, column: [...(lines.at(-1) ?? '')].length + 1 };
}
