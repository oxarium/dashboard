import {
	firstPage,
	nextPage,
	pageQuery,
	quoteLiteral,
	type PageStart,
	type Sort,
	type TableSpec
} from '#lib/features/databases/sql.js';
import { describe, expect, it } from 'vitest';
import { catalogFor } from './catalog';
import { SqlError, executeSql, tokenize, type SqlOptions } from './sql';

const storefront = catalogFor('storefront');
const READ: SqlOptions = { readOnly: true, maxRows: 500 };
const run = (sql: string, options: Partial<SqlOptions> = {}) =>
	executeSql(sql, storefront, { ...READ, ...options });

function failure(sql: string, options: Partial<SqlOptions> = {}): SqlError {
	try {
		run(sql, options);
	} catch (error) {
		if (error instanceof SqlError) return error;
		throw error;
	}
	throw new Error(`expected ${sql} to fail`);
}

/** Pages through a table the way the table viewer does; returns every row. */
function walk(spec: TableSpec, sort: Sort | null, pageSize: number) {
	const rows: unknown[][] = [];
	let start: PageStart | null = firstPage(spec, sort);
	let columns: { name: string }[] = [];
	for (let pages = 0; start && pages < 1000; pages++) {
		const result = run(pageQuery(spec, sort, start, pageSize), { maxRows: pageSize + 1 });
		columns = result.columns;
		rows.push(...result.rows.slice(0, pageSize));
		start = nextPage(spec, start, columns, result.rows, pageSize);
	}
	return { rows, columns };
}

describe('mock SQL: statements the table viewer generates', () => {
	it('pages through a bigint key with keyset pagination', () => {
		const spec = { schema: 'public', table: 'orders', key: ['id'] };
		const first = pageQuery(spec, null, firstPage(spec, null), 100);
		expect(first).toBe('SELECT * FROM "public"."orders" ORDER BY "id" ASC LIMIT 101');
		const page = run(first);
		expect(page.rows).toHaveLength(101);
		expect(page.rows[0][0]).toBe('1');
		const { rows } = walk(spec, null, 250);
		expect(rows).toHaveLength(2500);
		// int8 keys come back as strings but compare as numbers ('10' after '9').
		expect(rows.map((r) => Number(r[0]))).toEqual(Array.from({ length: 2500 }, (_, i) => i + 1));
	});

	it('pages backwards with < on a descending key', () => {
		const spec = { schema: 'public', table: 'orders', key: ['id'] };
		const sort: Sort = { column: 'id', direction: 'desc' };
		const sql = pageQuery(spec, sort, { mode: 'keyset', after: ['2400'] }, 10);
		expect(sql).toContain(`WHERE ("id") < ('2400') ORDER BY "id" DESC`);
		expect(run(sql).rows.map((r) => r[0])).toEqual(
			Array.from({ length: 11 }, (_, i) => String(2399 - i))
		);
	});

	it('walks a composite key (bigint, integer) in natural order', () => {
		const spec = { schema: 'public', table: 'order_items', key: ['order_id', 'line'] };
		const sql = pageQuery(spec, null, { mode: 'keyset', after: ['9', 3] }, 4);
		expect(sql).toBe(
			`SELECT * FROM "public"."order_items" WHERE ("order_id", "line") > ('9', '3') ORDER BY "order_id" ASC, "line" ASC LIMIT 5`
		);
		// Order 9 has lines 1..1 (1 + 9 % 3), so the next rows are 10/1, 10/2, 11/1, 11/2, 11/3.
		expect(run(sql).rows.map((r) => [r[0], r[1]])).toEqual([
			['10', 1],
			['10', 2],
			['11', 1],
			['11', 2],
			['11', 3]
		]);
		const table = storefront[0].tables.find((t) => t.name === 'order_items')!;
		const { rows } = walk(spec, null, 700);
		expect(rows).toHaveLength(table.rows);
		for (let i = 1; i < rows.length; i++) {
			const [a, b] = [rows[i - 1], rows[i]];
			const order = Number(a[0]) - Number(b[0]) || (a[1] as number) - (b[1] as number);
			expect(order).toBeLessThan(0);
		}
	});

	it("reads E'' literals with backslashes and '' quotes", () => {
		expect(quoteLiteral('20261015_orders\\x')).toBe("E'20261015_orders\\\\x'");
		const [token] = tokenize("E'a\\\\b''c\\n'");
		expect(token).toMatchObject({ kind: 'string', value: "a\\b'c\n" });
		const spec = { schema: '_platform', table: 'migrations', key: ['name'] };
		const sql = pageQuery(spec, null, { mode: 'keyset', after: ['20261015_orders\\x'] }, 10);
		expect(run(sql).rows.map((r) => r[0])).toEqual(['20261103_products', '20261128_daily_report']);
		const quoted = pageQuery(spec, null, { mode: 'keyset', after: ["it's"] }, 10);
		expect(quoted).toContain("('it''s')");
		expect(run(quoted).rows).toEqual([]);
	});

	it('serves the quoted, wide "Daily Report" table sorted by another column', () => {
		const spec = { schema: 'public', table: 'Daily Report', key: ['id'] };
		const sort: Sort = { column: 'Notes (internal)', direction: 'desc' };
		const sql = pageQuery(spec, sort, firstPage(spec, sort), 20);
		expect(sql).toBe(
			'SELECT * FROM "public"."Daily Report" ORDER BY "Notes (internal)" DESC NULLS LAST, "id" ASC LIMIT 21'
		);
		const result = run(sql);
		expect(result.columns.length).toBeGreaterThanOrEqual(40);
		const notes = result.columns.findIndex((c) => c.name === 'Notes (internal)');
		const values = result.rows.map((r) => r[notes]);
		expect(values.slice(0, 12).every((v) => typeof v === 'string')).toBe(true);
		expect(values.at(-1)).toBeNull();
		const commentary = result.columns.findIndex((c) => c.name === 'commentary');
		const long = run('SELECT * FROM "Daily Report" WHERE "id" = 1').rows[0][commentary];
		expect((long as string).length).toBeGreaterThanOrEqual(2000);
		const offset = pageQuery(spec, sort, { mode: 'offset', offset: 40 }, 20);
		expect(run(offset).rows).toHaveLength(20);
	});

	it('keeps column types: numbers only for int2/int4/float, strings for the rest', () => {
		const product = run('SELECT * FROM products LIMIT 1');
		expect(product.columns.map((c) => c.type)).toEqual([
			'uuid',
			'text',
			'text',
			'jsonb',
			'bytea',
			'bool'
		]);
		const [id, , , attributes, image, active] = product.rows[0];
		expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
		expect(JSON.parse(attributes as string)).toHaveProperty('tags');
		expect(image).toMatch(/^\\x89504e47/);
		expect(active).toBe(true);
		const report = run(
			'SELECT "id", "metric_01", "metric_02", "conversion_rate" FROM "Daily Report"'
		);
		const [reportId, int4, numeric, float8] = report.rows[0];
		expect([typeof reportId, typeof int4, typeof numeric, typeof float8]).toEqual([
			'number',
			'number',
			'string',
			'number'
		]);
		const order = run('select id, total, placed_at, notes from orders limit 5').rows[4];
		expect(order[0]).toBe('5');
		expect(order[1]).toMatch(/^\d+\.\d{2}$/);
		expect(order[2]).toMatch(/^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d\+00$/);
		expect(typeof order[3]).toBe('string');
	});
});

describe('mock SQL: hand-written statements', () => {
	it('answers the canned queries, case-insensitively, with or without schema and ;', () => {
		expect(run('select 1')).toMatchObject({
			columns: [{ name: '?column?', type: 'int4' }],
			rows: [[1]],
			command_tag: 'SELECT 1'
		});
		expect(run('SELECT now();').rows[0][0]).toMatch(/^\d{4}-\d\d-\d\d /);
		expect(String(run('select version()').rows[0][0])).toContain('PostgreSQL 18');
		expect(run('SELECT COUNT(*) FROM orders').rows).toEqual([['2500']]);
		expect(run('select count(*) from "public"."customers";').rows).toEqual([['1200']]);
		expect(run('select * from public.orders limit 3').rows).toHaveLength(3);
		expect(run('Select Email, name From customers Limit 2').columns).toEqual([
			{ name: 'email', type: 'citext' },
			{ name: 'name', type: 'text' }
		]);
		expect(run('select * from active_customers limit 1').columns).toHaveLength(4);
		expect(run('select * from _platform.migrations').row_count).toBe(4);
	});

	it('truncates at max_rows (default 500, up to 5000)', () => {
		const result = run('select * from events');
		expect(result).toMatchObject({ row_count: 500, truncated: true, command_tag: 'SELECT 500' });
		expect(run('select * from events', { maxRows: 5000 })).toMatchObject({
			row_count: 5000,
			truncated: true
		});
		expect(run('select * from customers', { maxRows: 5000 })).toMatchObject({
			row_count: 1200,
			truncated: false
		});
	});

	it('fails like Postgres, with SQLSTATE and 1-based positions', () => {
		expect(failure('selec 1')).toMatchObject({
			sqlstate: '42601',
			message: 'syntax error at or near "selec"',
			position: 1
		});
		expect(failure('select * from nope')).toMatchObject({
			sqlstate: '42P01',
			message: 'relation "nope" does not exist',
			position: 15
		});
		expect(failure('select * from public.nope')).toMatchObject({
			message: 'relation "public.nope" does not exist',
			position: 15
		});
		expect(failure('SELECT * FROM "naïve" LIMIT 1')).toMatchObject({
			sqlstate: '42P01',
			message: 'relation "naïve" does not exist',
			position: 15
		});
		expect(failure('select * from "my ""table"""').message).toBe(
			'relation "my "table"" does not exist'
		);
		expect(failure('select nope from orders')).toMatchObject({ sqlstate: '42703', position: 8 });
		expect(failure("select 'abc")).toMatchObject({ sqlstate: '42601', position: 8 });
		expect(failure('select * from "orders')).toMatchObject({ sqlstate: '42601', position: 15 });
		expect(failure('select 1/0')).toMatchObject({
			sqlstate: '22012',
			message: 'division by zero',
			position: null
		});
		expect(failure('SELECT * FROM "public"."orders" WHERE ("id") > (\'x\')')).toMatchObject({
			sqlstate: '22P02',
			message: 'invalid input syntax for type bigint: "x"'
		});
	});

	it('refuses writes in read-only mode and runs them otherwise', () => {
		expect(failure("UPDATE orders SET status = 'paid' WHERE id = 1")).toMatchObject({
			sqlstate: '25006',
			message: 'cannot execute UPDATE in a read-only transaction'
		});
		expect(failure('drop table orders')).toMatchObject({
			sqlstate: '25006',
			message: 'cannot execute DROP TABLE in a read-only transaction'
		});
		const update = run("update orders set status = 'paid' where id = 1", { readOnly: false });
		expect(update.command_tag).toMatch(/^UPDATE \d+$/);
		expect(update.rows).toEqual([]);
		expect(run('insert into customers (email) values (1)', { readOnly: false }).command_tag).toBe(
			'INSERT 0 1'
		);
		expect(run('create table things (id int)', { readOnly: false }).command_tag).toBe(
			'CREATE TABLE'
		);
		expect(run('truncate events', { readOnly: false }).command_tag).toBe('TRUNCATE TABLE');
		expect(
			failure("insert into _platform.migrations values ('x')", { readOnly: false })
		).toMatchObject({ sqlstate: '42501', message: 'permission denied for schema _platform' });
		expect(failure('delete from nope', { readOnly: false }).sqlstate).toBe('42P01');
	});
});
