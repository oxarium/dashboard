import { describe, expect, it } from 'vitest';
import {
	firstPage,
	nextPage,
	pageQuery,
	qualifiedName,
	quoteIdent,
	quoteLiteral,
	usesKeyset,
	type TableSpec
} from './sql';
import { tunnelCommand, tunnelUrl } from './tunnel';

describe('quoteIdent', () => {
	it.each([
		['orders', '"orders"'],
		['select', '"select"'],
		['user', '"user"'],
		['Order Items', '"Order Items"'],
		['CamelCase', '"CamelCase"'],
		['naïve_日本', '"naïve_日本"'],
		['😀', '"😀"'],
		['my "table"', '"my ""table"""'],
		['"', '""""'],
		["it's", '"it\'s"'],
		['a;DROP TABLE x;--', '"a;DROP TABLE x;--"']
	])('%s → %s', (name, quoted) => {
		expect(quoteIdent(name)).toBe(quoted);
	});

	it('refuses what Postgres cannot name', () => {
		expect(() => quoteIdent('')).toThrow(RangeError);
		expect(() => quoteIdent('a\0b')).toThrow(RangeError);
	});

	it('qualifies schema and table separately (a dot is part of a name)', () => {
		expect(qualifiedName('public', 'a.b')).toBe('"public"."a.b"');
		expect(qualifiedName('Daily Report', 'select')).toBe('"Daily Report"."select"');
	});
});

describe('quoteLiteral', () => {
	it.each([
		['42', "'42'"],
		[42, "'42'"],
		[true, "'true'"],
		["O'Brien", "'O''Brien'"],
		["'; DROP TABLE x; --", "'''; DROP TABLE x; --'"],
		['naïve 日本 😀', "'naïve 日本 😀'"],
		['C:\\path', "E'C:\\\\path'"],
		['\\x00ff', "E'\\\\x00ff'"],
		["a\\'b", "E'a\\\\''b'"]
	])('%s → %s', (value, literal) => {
		expect(quoteLiteral(value)).toBe(literal);
	});

	it('refuses NUL', () => {
		expect(() => quoteLiteral('a\0')).toThrow(RangeError);
	});
});

const orders: TableSpec = { schema: 'public', table: 'orders', key: ['id'] };
const items: TableSpec = { schema: 'public', table: 'order_items', key: ['order_id', 'line'] };
const events: TableSpec = { schema: 'public', table: 'events', key: [] };
const report: TableSpec = { schema: 'public', table: 'Daily Report', key: ['Day'] };

describe('pageQuery', () => {
	it('starts keyset pages in key order', () => {
		expect(pageQuery(orders, null, firstPage(orders, null), 100)).toBe(
			'SELECT * FROM "public"."orders" ORDER BY "id" ASC LIMIT 101'
		);
	});

	it('continues after the last key, quoting values as literals', () => {
		expect(pageQuery(orders, null, { mode: 'keyset', after: [100] }, 100)).toBe(
			`SELECT * FROM "public"."orders" WHERE ("id") > ('100') ORDER BY "id" ASC LIMIT 101`
		);
		expect(pageQuery(items, null, { mode: 'keyset', after: ['7', "it's"] }, 50)).toBe(
			`SELECT * FROM "public"."order_items" WHERE ("order_id", "line") > ('7', 'it''s') ORDER BY "order_id" ASC, "line" ASC LIMIT 51`
		);
	});

	it('walks backwards with < when sorted by the key descending', () => {
		const sort = { column: 'id', direction: 'desc' } as const;
		expect(usesKeyset(orders, sort)).toBe(true);
		expect(pageQuery(orders, sort, { mode: 'keyset', after: ['2400'] }, 100)).toBe(
			`SELECT * FROM "public"."orders" WHERE ("id") < ('2400') ORDER BY "id" DESC LIMIT 101`
		);
	});

	it('quotes reserved words, spaces and case in names', () => {
		expect(pageQuery(report, null, { mode: 'keyset', after: ['2026-12-01'] }, 10)).toBe(
			`SELECT * FROM "public"."Daily Report" WHERE ("Day") > ('2026-12-01') ORDER BY "Day" ASC LIMIT 11`
		);
	});

	it('uses offsets for another sort column, breaking ties by the key', () => {
		const sort = { column: 'total', direction: 'desc' } as const;
		expect(usesKeyset(orders, sort)).toBe(false);
		expect(firstPage(orders, sort)).toEqual({ mode: 'offset', offset: 0 });
		expect(pageQuery(orders, sort, { mode: 'offset', offset: 200 }, 100)).toBe(
			'SELECT * FROM "public"."orders" ORDER BY "total" DESC NULLS LAST, "id" ASC LIMIT 101 OFFSET 200'
		);
	});

	it('uses offsets without an order when there is no key and no sort', () => {
		expect(firstPage(events, null)).toEqual({ mode: 'offset', offset: 0 });
		expect(pageQuery(events, null, { mode: 'offset', offset: 0 }, 100)).toBe(
			'SELECT * FROM "public"."events" LIMIT 101'
		);
		expect(
			pageQuery(
				events,
				{ column: 'select', direction: 'asc' },
				{ mode: 'offset', offset: 100 },
				100
			)
		).toBe('SELECT * FROM "public"."events" ORDER BY "select" ASC NULLS LAST LIMIT 101 OFFSET 100');
	});

	it('keeps a composite key on offsets when sorting by one of its columns', () => {
		expect(usesKeyset(items, { column: 'order_id', direction: 'asc' })).toBe(false);
		expect(
			pageQuery(items, { column: 'line', direction: 'asc' }, { mode: 'offset', offset: 0 }, 10)
		).toBe(
			'SELECT * FROM "public"."order_items" ORDER BY "line" ASC NULLS LAST, "order_id" ASC LIMIT 11'
		);
	});

	it('rejects inconsistent input instead of building odd SQL', () => {
		expect(() => pageQuery(orders, null, { mode: 'keyset', after: [1, 2] }, 10)).toThrow();
		expect(() => pageQuery(orders, null, { mode: 'keyset', after: [null] }, 10)).toThrow();
		expect(() => pageQuery(events, null, { mode: 'keyset', after: null }, 10)).toThrow();
		expect(() => pageQuery(orders, null, { mode: 'offset', offset: -1 }, 10)).toThrow();
		expect(() => pageQuery(orders, null, { mode: 'offset', offset: 0 }, 0)).toThrow();
	});
});

describe('nextPage', () => {
	const columns = [{ name: 'id' }, { name: 'total' }];
	const rows = (count: number, from = 1) =>
		Array.from({ length: count }, (_, i) => [String(from + i), '9.50']);

	it('stops when the extra row is missing', () => {
		expect(nextPage(orders, firstPage(orders, null), columns, rows(100), 100)).toBeNull();
		expect(nextPage(orders, firstPage(orders, null), columns, rows(3), 100)).toBeNull();
	});

	it('continues after the key of the last shown row (not the extra one)', () => {
		expect(nextPage(orders, firstPage(orders, null), columns, rows(101), 100)).toEqual({
			mode: 'keyset',
			after: ['100']
		});
	});

	it('moves offsets by a page', () => {
		expect(nextPage(events, { mode: 'offset', offset: 200 }, columns, rows(101), 100)).toEqual({
			mode: 'offset',
			offset: 300
		});
	});

	it('gives up on keyset paging when the key column is not in the result', () => {
		expect(
			nextPage(orders, firstPage(orders, null), [{ name: 'total' }], rows(101), 100)
		).toBeNull();
	});
});

describe('tunnel', () => {
	it('builds the local URL, encoding the login', () => {
		expect(tunnelUrl('s_7hq2m4xk.k3x9p2m7q4r8tz', 'pa:ss/w@rd')).toBe(
			'postgres://s_7hq2m4xk.k3x9p2m7q4r8tz:pa%3Ass%2Fw%40rd@127.0.0.1:54329/main?sslmode=disable'
		);
	});

	it('quotes odd environment names for the shell', () => {
		expect(tunnelCommand('production')).toBe('oxa db tunnel --env production --port 54329');
		expect(tunnelCommand("a b'c", 6000)).toBe(`oxa db tunnel --env 'a b'\\''c' --port 6000`);
	});
});
