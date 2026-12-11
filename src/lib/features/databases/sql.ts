// SQL the dashboard generates itself (table viewer). Everything a user or the database named is
// quoted here: identifiers always in double quotes, values as string literals that Postgres
// resolves against the column type. Statements run read-only through `POST …/query`.
import type { QueryValue } from '#lib/api/types.js';

/**
 * A Postgres identifier, always quoted: keeps case, unicode, spaces and reserved words intact
 * (`select`, `User`, `naïve`, `my "table"` → `"my ""table"""`).
 */
export function quoteIdent(name: string): string {
	if (name.length === 0) throw new RangeError('empty identifier');
	if (name.includes('\0')) throw new RangeError('identifier contains NUL');
	return `"${name.replaceAll('"', '""')}"`;
}

/** `"schema"."table"`. */
export function qualifiedName(schema: string, table: string): string {
	return `${quoteIdent(schema)}.${quoteIdent(table)}`;
}

/**
 * A value as a string literal of unknown type, so Postgres casts it to the column it is compared
 * with (numbers, uuids and timestamps included). A backslash switches to an escape string, which
 * reads the same whatever `standard_conforming_strings` is set to.
 */
export function quoteLiteral(value: string | number | boolean): string {
	const text = String(value);
	if (text.includes('\0')) throw new RangeError('literal contains NUL');
	const quoted = text.replaceAll("'", "''");
	return text.includes('\\') ? `E'${quoted.replaceAll('\\', '\\\\')}'` : `'${quoted}'`;
}

export type SortDirection = 'asc' | 'desc';
export type Sort = { column: string; direction: SortDirection };

export type TableSpec = {
	schema: string;
	table: string;
	/** Primary key columns in key order; empty when the relation has none (views, heap tables). */
	key: string[];
};

/**
 * Where a page starts. Keyset pages continue after the key of the previous page's last row
 * (stable and cheap on big tables); offset pages are used when sorting by another column or
 * when there is no primary key.
 */
export type PageStart =
	{ mode: 'keyset'; after: QueryValue[] | null } | { mode: 'offset'; offset: number };

/** Keyset paging needs a key, and the order must be the key order. */
export function usesKeyset(spec: TableSpec, sort: Sort | null): boolean {
	if (spec.key.length === 0) return false;
	if (!sort) return true;
	return spec.key.length === 1 && sort.column === spec.key[0];
}

export function firstPage(spec: TableSpec, sort: Sort | null): PageStart {
	return usesKeyset(spec, sort) ? { mode: 'keyset', after: null } : { mode: 'offset', offset: 0 };
}

const DIRECTION: Record<SortDirection, string> = { asc: 'ASC', desc: 'DESC' };

/**
 * One page of rows. Asks for `pageSize + 1` rows: the extra one only tells whether there is a
 * next page.
 *
 *   SELECT * FROM "public"."orders" ORDER BY "id" ASC LIMIT 101
 *   SELECT * FROM "public"."items" WHERE ("order_id", "line") > ('7', '2') ORDER BY "order_id" ASC, "line" ASC LIMIT 101
 *   SELECT * FROM "public"."events" ORDER BY "kind" DESC NULLS LAST, "id" ASC LIMIT 101 OFFSET 200
 */
export function pageQuery(
	spec: TableSpec,
	sort: Sort | null,
	start: PageStart,
	pageSize: number
): string {
	if (!Number.isInteger(pageSize) || pageSize < 1) throw new RangeError('page size');
	const parts = [`SELECT * FROM ${qualifiedName(spec.schema, spec.table)}`];
	if (start.mode === 'keyset') {
		if (!usesKeyset(spec, sort)) throw new RangeError('keyset paging needs the key order');
		const direction = sort?.direction ?? 'asc';
		if (start.after) {
			if (start.after.length !== spec.key.length) throw new RangeError('cursor/key mismatch');
			const columns = spec.key.map(quoteIdent).join(', ');
			const values = start.after.map((value) => {
				if (value === null) throw new RangeError('null key value');
				return quoteLiteral(value);
			});
			parts.push(`WHERE (${columns}) ${direction === 'asc' ? '>' : '<'} (${values.join(', ')})`);
		}
		parts.push(
			`ORDER BY ${spec.key.map((column) => `${quoteIdent(column)} ${DIRECTION[direction]}`).join(', ')}`
		);
		parts.push(`LIMIT ${pageSize + 1}`);
		return parts.join(' ');
	}
	if (!Number.isInteger(start.offset) || start.offset < 0) throw new RangeError('offset');
	const order: string[] = [];
	if (sort) order.push(`${quoteIdent(sort.column)} ${DIRECTION[sort.direction]} NULLS LAST`);
	// Ties broken by the key so that offsets stay stable between pages.
	for (const column of spec.key) {
		if (column !== sort?.column) order.push(`${quoteIdent(column)} ASC`);
	}
	if (order.length > 0) parts.push(`ORDER BY ${order.join(', ')}`);
	parts.push(`LIMIT ${pageSize + 1}`);
	if (start.offset > 0) parts.push(`OFFSET ${start.offset}`);
	return parts.join(' ');
}

/** Where the page after `rows` starts (rows as returned, i.e. possibly pageSize + 1 of them). */
export function nextPage(
	spec: TableSpec,
	start: PageStart,
	columns: readonly { name: string }[],
	rows: readonly QueryValue[][],
	pageSize: number
): PageStart | null {
	if (rows.length <= pageSize) return null;
	if (start.mode === 'offset') return { mode: 'offset', offset: start.offset + pageSize };
	const last = rows[pageSize - 1];
	if (!last) return null;
	const indexes = spec.key.map((name) => columns.findIndex((column) => column.name === name));
	if (indexes.some((index) => index < 0)) return null;
	return { mode: 'keyset', after: indexes.map((index) => last[index] ?? null) };
}
