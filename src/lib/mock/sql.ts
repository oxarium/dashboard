// A tiny fake SQL layer for the mock console and table viewer (development only). It understands
// the statements the dashboard generates (see features/databases/sql.ts) and a few hand-written
// ones, and fails like Postgres does otherwise: a SQLSTATE, a message and a 1-based position.
//
//   SELECT * FROM "s"."t" [WHERE ("k1", "k2") > ('v1', E'v\\2')] [ORDER BY "c" DESC NULLS LAST, …]
//     [LIMIT n] [OFFSET n]
//   SELECT 1 | now() | version() | 1/0 | pg_sleep(n) | count(*) FROM t | a, b FROM t [LIMIT n]
//   INSERT / UPDATE / DELETE / CREATE / DROP / ALTER / TRUNCATE / GRANT / REVOKE (write mode only)
import type { QueryResult, QueryValue } from '#lib/api/types.js';
import { pgTimestamp, type SampleColumn, type SampleSchema, type SampleTable } from './catalog';

export class SqlError extends Error {
	constructor(
		readonly sqlstate: string,
		message: string,
		/** 1-based character position in the statement, when Postgres would report one. */
		readonly position: number | null = null
	) {
		super(message);
	}
}

export type SqlOptions = {
	readOnly: boolean;
	maxRows: number;
	now?: number;
	/** Result size limit in bytes (contract: 4 MiB). */
	maxBytes?: number;
};

export type SqlOutcome = Omit<QueryResult, 'duration_ms'> & {
	/** pg_sleep(n): how long the statement "ran" (ms). */
	sleepMs: number;
};

// ------------------------------------------------------------------ tokens

type TokenKind = 'word' | 'quoted' | 'string' | 'number' | 'symbol';
type Token = {
	kind: TokenKind;
	/** As written. */
	text: string;
	/** Unquoted value: words lowercased, quoted identifiers and strings unescaped. */
	value: string;
	/** Index in the source string (UTF-16 units). */
	start: number;
};

const WORD_START = /[A-Za-z_\u0080-￿]/;
const WORD_PART = /[A-Za-z0-9_$\u0080-￿]/;
const SYMBOLS = [
	'<=',
	'>=',
	'<>',
	'!=',
	'(',
	')',
	',',
	'.',
	'*',
	';',
	'/',
	'<',
	'>',
	'=',
	'+',
	'-'
];
const ESCAPES: Record<string, string> = { n: '\n', t: '\t', r: '\r', b: '\b', f: '\f' };

/** Character position as Postgres counts it (code points, 1-based). */
function positionOf(sql: string, index: number): number {
	return [...sql.slice(0, index)].length + 1;
}

export function tokenize(sql: string): Token[] {
	const tokens: Token[] = [];
	let i = 0;
	while (i < sql.length) {
		const char = sql[i];
		if (/\s/.test(char)) {
			i++;
		} else if (sql.startsWith('--', i)) {
			const end = sql.indexOf('\n', i);
			i = end === -1 ? sql.length : end + 1;
		} else if (sql.startsWith('/*', i)) {
			const end = sql.indexOf('*/', i + 2);
			if (end === -1)
				throw new SqlError('42601', 'unterminated /* comment at or near "/*"', positionOf(sql, i));
			i = end + 2;
		} else if (char === '"') {
			let value = '';
			let j = i + 1;
			for (;;) {
				if (j >= sql.length)
					throw new SqlError(
						'42601',
						`unterminated quoted identifier at or near "${sql.slice(i)}"`,
						positionOf(sql, i)
					);
				if (sql[j] === '"') {
					if (sql[j + 1] === '"') {
						value += '"';
						j += 2;
						continue;
					}
					break;
				}
				value += sql[j];
				j++;
			}
			if (value === '')
				throw new SqlError(
					'42601',
					'zero-length delimited identifier at or near """"',
					positionOf(sql, i)
				);
			tokens.push({ kind: 'quoted', text: sql.slice(i, j + 1), value, start: i });
			i = j + 1;
		} else if (char === "'" || ((char === 'E' || char === 'e') && sql[i + 1] === "'")) {
			const escape = char !== "'";
			let value = '';
			let j = i + (escape ? 2 : 1);
			for (;;) {
				if (j >= sql.length)
					throw new SqlError(
						'42601',
						`unterminated quoted string at or near "${sql.slice(i)}"`,
						positionOf(sql, i)
					);
				const c = sql[j];
				if (escape && c === '\\' && j + 1 < sql.length) {
					const next = sql[j + 1];
					value += ESCAPES[next] ?? next;
					j += 2;
					continue;
				}
				if (c === "'") {
					if (sql[j + 1] === "'") {
						value += "'";
						j += 2;
						continue;
					}
					break;
				}
				value += c;
				j++;
			}
			tokens.push({ kind: 'string', text: sql.slice(i, j + 1), value, start: i });
			i = j + 1;
		} else if (/[0-9]/.test(char) || (char === '.' && /[0-9]/.test(sql[i + 1] ?? ''))) {
			const match = /^(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?/.exec(sql.slice(i))!;
			tokens.push({ kind: 'number', text: match[0], value: match[0], start: i });
			i += match[0].length;
		} else if (WORD_START.test(char)) {
			let j = i + 1;
			while (j < sql.length && WORD_PART.test(sql[j])) j++;
			const text = sql.slice(i, j);
			tokens.push({ kind: 'word', text, value: text.toLowerCase(), start: i });
			i = j;
		} else {
			const symbol = SYMBOLS.find((s) => sql.startsWith(s, i));
			if (!symbol)
				throw new SqlError('42601', `syntax error at or near "${char}"`, positionOf(sql, i));
			tokens.push({ kind: 'symbol', text: symbol, value: symbol, start: i });
			i += symbol.length;
		}
	}
	return tokens;
}

// ------------------------------------------------------------------ values

const NUMERIC_TYPES = new Set(['int2', 'int4', 'int8', 'numeric', 'float8']);
const JSON_NUMBER_TYPES = new Set(['int2', 'int4', 'float4', 'float8']);
const TYPE_NAMES: Record<string, string> = { int8: 'bigint', int4: 'integer', int2: 'smallint' };

/** Postgres ordering for two non-null values of a column type. */
function compare(a: QueryValue, b: QueryValue, type: string): number {
	if (NUMERIC_TYPES.has(type)) {
		const x = Number(a);
		const y = Number(b);
		return x < y ? -1 : x > y ? 1 : 0;
	}
	// false < true
	if (type === 'bool') return Number(a === true) - Number(b === true);
	let x = String(a);
	let y = String(b);
	if (type === 'citext') {
		x = x.toLowerCase();
		y = y.toLowerCase();
	}
	return x < y ? -1 : x > y ? 1 : 0;
}

/** A string literal compared with a column: cast to the column type like Postgres would. */
function coerce(literal: Token, column: SampleColumn, sql: string): QueryValue {
	if (NUMERIC_TYPES.has(column.type)) {
		const value = literal.value.trim();
		const integer = column.type !== 'numeric' && column.type !== 'float8';
		if (!(integer ? /^[+-]?\d+$/ : /^[+-]?(\d+(\.\d*)?|\.\d+)$/).test(value)) {
			throw new SqlError(
				'22P02',
				`invalid input syntax for type ${TYPE_NAMES[column.type] ?? column.type}: "${literal.value}"`,
				positionOf(sql, literal.start)
			);
		}
		return JSON_NUMBER_TYPES.has(column.type) ? Number(value) : value;
	}
	if (column.type === 'bool') return /^(t|true|y|yes|on|1)$/i.test(literal.value.trim());
	return literal.value;
}

// ------------------------------------------------------------------ parsing helpers

class Cursor {
	i = 0;
	constructor(
		readonly sql: string,
		readonly tokens: Token[]
	) {}

	peek(offset = 0): Token | undefined {
		return this.tokens[this.i + offset];
	}
	next(): Token | undefined {
		return this.tokens[this.i++];
	}
	isWord(...words: string[]): boolean {
		const t = this.peek();
		return t?.kind === 'word' && words.includes(t.value);
	}
	isSymbol(symbol: string): boolean {
		const t = this.peek();
		return t?.kind === 'symbol' && t.value === symbol;
	}
	/** Postgres' generic complaint about the token at hand (or the end of the statement). */
	syntaxError(): SqlError {
		const t = this.peek();
		if (!t)
			return new SqlError(
				'42601',
				'syntax error at end of input',
				positionOf(this.sql, this.sql.length)
			);
		return new SqlError(
			'42601',
			`syntax error at or near "${t.text}"`,
			positionOf(this.sql, t.start)
		);
	}
	expectWord(word: string): Token {
		if (!this.isWord(word)) throw this.syntaxError();
		return this.next()!;
	}
	expectSymbol(symbol: string): Token {
		if (!this.isSymbol(symbol)) throw this.syntaxError();
		return this.next()!;
	}
	identifier(): Token {
		const t = this.peek();
		if (
			!t ||
			(t.kind !== 'word' && t.kind !== 'quoted') ||
			(t.kind === 'word' && RESERVED.has(t.value))
		)
			throw this.syntaxError();
		return this.next()!;
	}
	integer(): number {
		const t = this.peek();
		if (t?.kind !== 'number' || !/^\d+$/.test(t.value)) throw this.syntaxError();
		this.next();
		return Number(t.value);
	}
	done(): boolean {
		return this.i >= this.tokens.length;
	}
}

/** Keywords that end a list or cannot be a bare name in the statements we parse. */
const RESERVED = new Set([
	'select',
	'from',
	'where',
	'order',
	'by',
	'limit',
	'offset',
	'and',
	'or',
	'as',
	'asc',
	'desc',
	'nulls',
	'group',
	'having',
	'union',
	'table',
	'into'
]);

type Relation = { schema: SampleSchema; table: SampleTable; token: Token; alias: string };

function readName(cur: Cursor): { schema: Token | null; name: Token } {
	const first = cur.identifier();
	if (cur.isSymbol('.')) {
		cur.next();
		return { schema: first, name: cur.identifier() };
	}
	return { schema: null, name: first };
}

function resolveRelation(cur: Cursor, catalog: SampleSchema[]): Relation {
	const { schema: schemaToken, name } = readName(cur);
	const written = schemaToken ? `${schemaToken.value}.${name.value}` : name.value;
	let schema: SampleSchema | undefined;
	if (schemaToken) {
		schema = catalog.find((s) => s.name === schemaToken.value);
		if (!schema)
			throw new SqlError(
				'3F000',
				`schema "${schemaToken.value}" does not exist`,
				positionOf(cur.sql, schemaToken.start)
			);
	} else {
		schema = catalog.find(
			(s) => s.name === 'public' && s.tables.some((t) => t.name === name.value)
		);
	}
	const table = schema?.tables.find((t) => t.name === name.value);
	if (!schema || !table) {
		throw new SqlError(
			'42P01',
			`relation "${written}" does not exist`,
			positionOf(cur.sql, (schemaToken ?? name).start)
		);
	}
	// An optional alias: FROM orders o / FROM orders AS o.
	let alias = table.name;
	if (cur.isWord('as')) {
		cur.next();
		alias = cur.identifier().value;
	} else {
		const t = cur.peek();
		if ((t?.kind === 'word' && !RESERVED.has(t.value)) || t?.kind === 'quoted')
			alias = cur.next()!.value;
	}
	return { schema, table, token: schemaToken ?? name, alias };
}

function columnIndex(relation: Relation, token: Token, sql: string): number {
	const index = relation.table.columns.findIndex((c) => c.name === token.value);
	if (index < 0)
		throw new SqlError(
			'42703',
			`column "${token.value}" does not exist`,
			positionOf(sql, token.start)
		);
	return index;
}

/** `name` or `alias.name` in the select list, WHERE or ORDER BY. */
function columnRef(cur: Cursor, relation: Relation | null): { index: number; token: Token } {
	let token = cur.identifier();
	if (cur.isSymbol('.')) {
		cur.next();
		const qualifier = token;
		token = cur.identifier();
		if (
			!relation ||
			(qualifier.value !== relation.alias && qualifier.value !== relation.table.name)
		) {
			throw new SqlError(
				'42P01',
				`missing FROM-clause entry for table "${qualifier.value}"`,
				positionOf(cur.sql, qualifier.start)
			);
		}
	}
	if (!relation)
		throw new SqlError(
			'42703',
			`column "${token.value}" does not exist`,
			positionOf(cur.sql, token.start)
		);
	return { index: columnIndex(relation, token, cur.sql), token };
}

// ------------------------------------------------------------------ SELECT

type Item =
	| { kind: 'star' }
	| { kind: 'count'; name: string }
	| { kind: 'column'; index: number; name: string }
	| { kind: 'constant'; name: string; type: string; value: QueryValue }
	| { kind: 'sleep'; seconds: number };

function numberConstant(token: Token): { type: string; value: QueryValue } {
	if (/^\d+$/.test(token.value)) {
		const n = Number(token.value);
		return n <= 2_147_483_647 ? { type: 'int4', value: n } : { type: 'int8', value: token.value };
	}
	return { type: 'numeric', value: token.value };
}

function readItem(cur: Cursor, relationAhead: () => Relation | null, now: number): Item {
	const t = cur.peek();
	if (!t) throw cur.syntaxError();
	if (t.kind === 'symbol' && t.value === '*') {
		cur.next();
		return { kind: 'star' };
	}
	if (t.kind === 'number') {
		cur.next();
		const left = numberConstant(t);
		if (cur.isSymbol('/')) {
			cur.next();
			const rt = cur.peek();
			if (rt?.kind !== 'number') throw cur.syntaxError();
			cur.next();
			const right = Number(rt.value);
			if (right === 0) throw new SqlError('22012', 'division by zero');
			const integer = left.type === 'int4' && /^\d+$/.test(rt.value);
			const value = Number(left.value) / right;
			return integer
				? { kind: 'constant', name: '?column?', type: 'int4', value: Math.trunc(value) }
				: { kind: 'constant', name: '?column?', type: 'numeric', value: String(value) };
		}
		return { kind: 'constant', name: '?column?', ...left };
	}
	if (t.kind === 'string') {
		cur.next();
		return { kind: 'constant', name: '?column?', type: 'text', value: t.value };
	}
	if (t.kind === 'word' && cur.peek(1)?.value === '(') {
		cur.next();
		cur.next();
		if (t.value === 'count') {
			if (cur.isSymbol('*')) cur.next();
			else cur.identifier();
			cur.expectSymbol(')');
			return { kind: 'count', name: 'count' };
		}
		if (t.value === 'pg_sleep') {
			const n = cur.peek();
			if (n?.kind !== 'number') throw cur.syntaxError();
			cur.next();
			cur.expectSymbol(')');
			return { kind: 'sleep', seconds: Number(n.value) };
		}
		cur.expectSymbol(')');
		if (t.value === 'now' || t.value === 'current_timestamp')
			return { kind: 'constant', name: 'now', type: 'timestamptz', value: pgTimestamp(now) };
		if (t.value === 'version')
			return {
				kind: 'constant',
				name: 'version',
				type: 'text',
				value:
					'PostgreSQL 18.1 on x86_64-pc-linux-musl, compiled by gcc (Alpine 14.2.0) 14.2.0, 64-bit'
			};
		if (t.value === 'current_database')
			return { kind: 'constant', name: 'current_database', type: 'name', value: 'main' };
		throw new SqlError(
			'42883',
			`function ${t.value}() does not exist`,
			positionOf(cur.sql, t.start)
		);
	}
	if (t.kind === 'word' && (t.value === 'true' || t.value === 'false')) {
		cur.next();
		return { kind: 'constant', name: 'bool', type: 'bool', value: t.value === 'true' };
	}
	if (t.kind === 'word' && t.value === 'null') {
		cur.next();
		return { kind: 'constant', name: '?column?', type: 'text', value: null };
	}
	// A column: resolved once FROM is known (it comes later in the statement).
	const start = cur.i;
	cur.identifier();
	if (cur.isSymbol('.')) {
		cur.next();
		cur.identifier();
	}
	const end = cur.i;
	const relation = relationAhead();
	const sub = new Cursor(cur.sql, cur.tokens);
	sub.i = start;
	const { index, token } = columnRef(sub, relation);
	if (sub.i !== end) throw cur.syntaxError();
	return { kind: 'column', index, name: token.value };
}

type Predicate = { columns: number[]; op: string; values: QueryValue[] };

function readPredicate(cur: Cursor, relation: Relation): Predicate {
	const columns: number[] = [];
	const literals: Token[] = [];
	const row = cur.isSymbol('(');
	if (row) {
		cur.next();
		do columns.push(columnRef(cur, relation).index);
		while (cur.isSymbol(',') && cur.next());
		cur.expectSymbol(')');
	} else {
		columns.push(columnRef(cur, relation).index);
	}
	const op = cur.next();
	if (op?.kind !== 'symbol' || !['=', '<', '>', '<=', '>=', '<>', '!='].includes(op.value)) {
		cur.i--;
		throw cur.syntaxError();
	}
	const literal = () => {
		const t = cur.next();
		if (!t || (t.kind !== 'string' && t.kind !== 'number')) {
			cur.i--;
			throw cur.syntaxError();
		}
		literals.push(t);
	};
	if (row) {
		cur.expectSymbol('(');
		do literal();
		while (cur.isSymbol(',') && cur.next());
		cur.expectSymbol(')');
	} else {
		literal();
	}
	if (literals.length !== columns.length) {
		throw new SqlError(
			'42601',
			'unequal number of entries in row expressions',
			positionOf(cur.sql, op.start)
		);
	}
	const values = literals.map((t, k) => coerce(t, relation.table.columns[columns[k]], cur.sql));
	return { columns, op: op.value, values };
}

function matches(row: QueryValue[], predicate: Predicate, table: SampleTable): boolean {
	// Row comparison: the first unequal pair decides; NULL makes the result unknown (no row).
	let order = 0;
	for (let k = 0; k < predicate.columns.length; k++) {
		const index = predicate.columns[k];
		const value = row[index] ?? null;
		const literal = predicate.values[k] ?? null;
		if (value === null || literal === null) return false;
		order = compare(value, literal, table.columns[index].type);
		if (order !== 0) break;
	}
	switch (predicate.op) {
		case '=':
			return order === 0;
		case '<':
			return order < 0;
		case '>':
			return order > 0;
		case '<=':
			return order <= 0;
		case '>=':
			return order >= 0;
		default:
			return order !== 0;
	}
}

type OrderTerm = { index: number; desc: boolean; nullsFirst: boolean };

function readOrder(cur: Cursor, relation: Relation | null): OrderTerm[] {
	const terms: OrderTerm[] = [];
	do {
		const { index } = columnRef(cur, relation);
		let desc = false;
		if (cur.isWord('asc', 'desc')) desc = cur.next()!.value === 'desc';
		let nullsFirst = desc;
		if (cur.isWord('nulls')) {
			cur.next();
			if (!cur.isWord('first', 'last')) throw cur.syntaxError();
			nullsFirst = cur.next()!.value === 'first';
		}
		terms.push({ index, desc, nullsFirst });
	} while (cur.isSymbol(',') && cur.next());
	return terms;
}

function select(cur: Cursor, catalog: SampleSchema[], options: SqlOptions): SqlOutcome {
	const now = options.now ?? Date.now();
	cur.expectWord('select');
	// FROM is needed to resolve columns in the select list: find it first, without consuming.
	let relation: Relation | null | undefined;
	const relationAhead = () => {
		if (relation !== undefined) return relation;
		let depth = 0;
		for (let k = cur.i; k < cur.tokens.length; k++) {
			const t = cur.tokens[k];
			if (t.value === '(') depth++;
			if (t.value === ')') depth--;
			if (depth === 0 && t.kind === 'word' && t.value === 'from') {
				const sub = new Cursor(cur.sql, cur.tokens);
				sub.i = k + 1;
				relation = resolveRelation(sub, catalog);
				return relation;
			}
		}
		relation = null;
		return relation;
	};
	const items: Item[] = [];
	do items.push(readItem(cur, relationAhead, now));
	while (cur.isSymbol(',') && cur.next());
	// Aliases for single items: SELECT 1 AS one.
	if (cur.isWord('as')) {
		cur.next();
		const alias = cur.identifier().value;
		const last = items[items.length - 1];
		if (last.kind === 'column' || last.kind === 'constant' || last.kind === 'count')
			last.name = alias;
	}

	let from: Relation | null = null;
	if (cur.isWord('from')) {
		cur.next();
		from = resolveRelation(cur, catalog);
	}
	let predicate: Predicate | null = null;
	if (cur.isWord('where')) {
		cur.next();
		if (!from) throw cur.syntaxError();
		predicate = readPredicate(cur, from);
	}
	let order: OrderTerm[] = [];
	if (cur.isWord('order')) {
		cur.next();
		cur.expectWord('by');
		order = readOrder(cur, from);
	}
	let limit: number | null = null;
	let offset = 0;
	while (cur.isWord('limit', 'offset')) {
		const word = cur.next()!.value;
		if (word === 'limit') {
			if (cur.isWord('all')) cur.next();
			else limit = cur.integer();
		} else {
			offset = cur.integer();
			if (cur.isWord('rows', 'row')) cur.next();
		}
	}
	if (!cur.done()) throw cur.syntaxError();

	// pg_sleep: one row, after the "time" it took.
	const sleep = items.find((item) => item.kind === 'sleep');
	if (sleep) {
		return {
			columns: [{ name: 'pg_sleep', type: 'void' }],
			rows: [['']],
			row_count: 1,
			truncated: false,
			command_tag: 'SELECT 1',
			sleepMs: Math.round(sleep.seconds * 1000)
		};
	}

	const table = from?.table;
	let rows: QueryValue[][] = table
		? Array.from({ length: table.rows }, (_, i) => table.row(i))
		: [[]];
	if (predicate && table) rows = rows.filter((row) => matches(row, predicate, table));

	if (items.some((item) => item.kind === 'count')) {
		const bad = items.find((item) => item.kind === 'column' || item.kind === 'star');
		if (bad) {
			throw new SqlError(
				'42803',
				`column "${bad.kind === 'column' ? `${from!.alias}.${bad.name}` : '*'}" must appear in the GROUP BY clause or be used in an aggregate function`
			);
		}
		const count = String(rows.length);
		return finish(
			items.map((item) =>
				item.kind === 'count' ? { name: item.name, type: 'int8' } : constantColumn(item)
			),
			[items.map((item) => (item.kind === 'count' ? count : constantValue(item)))],
			options
		);
	}

	if (order.length > 0 && table) {
		const indexed = rows.map((row, position) => ({ row, position }));
		indexed.sort((a, b) => {
			for (const term of order) {
				const x = a.row[term.index] ?? null;
				const y = b.row[term.index] ?? null;
				if (x === null || y === null) {
					if (x === y) continue;
					return (x === null) === term.nullsFirst ? -1 : 1;
				}
				const c = compare(x, y, table.columns[term.index].type);
				if (c !== 0) return term.desc ? -c : c;
			}
			return a.position - b.position;
		});
		rows = indexed.map((entry) => entry.row);
	}
	rows = rows.slice(offset, limit === null ? undefined : offset + limit);

	const columns: QueryResult['columns'] = [];
	const pickers: ((row: QueryValue[]) => QueryValue)[] = [];
	for (const item of items) {
		if (item.kind === 'star') {
			if (!table) throw new SqlError('42601', 'SELECT * with no tables specified is not valid');
			table.columns.forEach((column, index) => {
				columns.push({ name: column.name, type: column.type });
				pickers.push((row) => row[index] ?? null);
			});
		} else if (item.kind === 'column') {
			columns.push({ name: item.name, type: table!.columns[item.index].type });
			pickers.push((row) => row[item.index] ?? null);
		} else if (item.kind === 'constant') {
			columns.push(constantColumn(item));
			pickers.push(() => item.value);
		}
	}
	return finish(
		columns,
		rows.map((row) => pickers.map((pick) => pick(row))),
		options
	);
}

function constantColumn(item: Item): { name: string; type: string } {
	return item.kind === 'constant'
		? { name: item.name, type: item.type }
		: { name: '?column?', type: 'text' };
}

function constantValue(item: Item): QueryValue {
	return item.kind === 'constant' ? item.value : null;
}

function finish(
	columns: QueryResult['columns'],
	all: QueryValue[][],
	options: SqlOptions
): SqlOutcome {
	let rows = all;
	let truncated = false;
	if (rows.length > options.maxRows) {
		rows = rows.slice(0, options.maxRows);
		truncated = true;
	}
	// The 4 MiB result limit, measured like the API would serialize it.
	const maxBytes = options.maxBytes ?? 4 * 1024 * 1024;
	let size = 0;
	for (let k = 0; k < rows.length; k++) {
		size += JSON.stringify(rows[k]).length + 1;
		if (size > maxBytes) {
			rows = rows.slice(0, k);
			truncated = true;
			break;
		}
	}
	return {
		columns,
		rows,
		row_count: rows.length,
		truncated,
		command_tag: `SELECT ${rows.length}`,
		sleepMs: 0
	};
}

// ------------------------------------------------------------------ writes

const WRITE_VERBS = new Set([
	'insert',
	'update',
	'delete',
	'create',
	'drop',
	'alter',
	'truncate',
	'grant',
	'revoke'
]);
const NOT_SUPPORTED = new Set([
	'with',
	'explain',
	'show',
	'values',
	'table',
	'set',
	'begin',
	'commit',
	'rollback',
	'copy',
	'analyze',
	'vacuum'
]);
const OBJECT_KINDS = new Set([
	'table',
	'view',
	'index',
	'sequence',
	'schema',
	'extension',
	'function',
	'type',
	'policy',
	'publication',
	'materialized'
]);

function write(cur: Cursor, catalog: SampleSchema[], options: SqlOptions): SqlOutcome {
	const verb = cur.next()!;
	const VERB = verb.value.toUpperCase();
	let object = 'TABLE';
	let target: { schema: Token | null; name: Token } | null = null;
	let mustExist = true;
	const skip = (...words: string[]) => {
		while (cur.isWord(...words)) cur.next();
	};
	if (verb.value === 'insert') {
		cur.expectWord('into');
		target = readName(cur);
	} else if (verb.value === 'update') {
		skip('only');
		target = readName(cur);
	} else if (verb.value === 'delete') {
		cur.expectWord('from');
		skip('only');
		target = readName(cur);
	} else if (verb.value === 'truncate') {
		skip('table', 'only');
		target = readName(cur);
	} else if (verb.value === 'create' || verb.value === 'drop' || verb.value === 'alter') {
		skip('or', 'replace', 'unique', 'temporary', 'temp', 'unlogged');
		const kind = cur.peek();
		if (kind?.kind !== 'word' || !OBJECT_KINDS.has(kind.value)) throw cur.syntaxError();
		cur.next();
		if (kind.value === 'materialized') cur.expectWord('view');
		object = kind.value === 'materialized' ? 'MATERIALIZED VIEW' : kind.value.toUpperCase();
		skip('if', 'not', 'exists', 'concurrently');
		if (object === 'TABLE' || object === 'VIEW' || object === 'MATERIALIZED VIEW') {
			target = readName(cur);
			mustExist = verb.value !== 'create';
		}
	}

	// Postgres resolves names first, then refuses to write in a read-only transaction, then
	// checks privileges.
	let schemaName = 'public';
	if (target) {
		const schemaToken = target.schema;
		schemaName = schemaToken?.value ?? 'public';
		const schema = catalog.find((s) => s.name === schemaName);
		if (!schema)
			throw new SqlError(
				'3F000',
				`schema "${schemaName}" does not exist`,
				positionOf(cur.sql, (schemaToken ?? target.name).start)
			);
		if (mustExist && !schema.tables.some((t) => t.name === target.name.value)) {
			const written = schemaToken ? `${schemaToken.value}.${target.name.value}` : target.name.value;
			throw new SqlError(
				'42P01',
				`relation "${written}" does not exist`,
				positionOf(cur.sql, (schemaToken ?? target.name).start)
			);
		}
	}
	if (options.readOnly)
		throw new SqlError(
			'25006',
			`cannot execute ${VERB === 'CREATE' || VERB === 'DROP' || VERB === 'ALTER' ? `${VERB} ${object}` : VERB} in a read-only transaction`
		);
	if (target && catalog.find((s) => s.name === schemaName)?.locked) {
		throw new SqlError(
			'42501',
			`permission denied for schema ${schemaName}`,
			positionOf(cur.sql, (target.schema ?? target.name).start)
		);
	}
	const affected = 1 + (verb.start % 3);
	const tags: Record<string, string> = {
		insert: 'INSERT 0 1',
		update: `UPDATE ${affected}`,
		delete: `DELETE ${affected}`,
		truncate: 'TRUNCATE TABLE',
		grant: 'GRANT',
		revoke: 'REVOKE'
	};
	return {
		columns: [],
		rows: [],
		row_count:
			verb.value === 'insert'
				? 1
				: verb.value === 'update' || verb.value === 'delete'
					? affected
					: 0,
		truncated: false,
		command_tag: tags[verb.value] ?? `${VERB} ${object}`,
		sleepMs: 0
	};
}

// ------------------------------------------------------------------ entry point

/** Runs one statement against a sample catalog. Throws SqlError like Postgres would. */
export function executeSql(sql: string, catalog: SampleSchema[], options: SqlOptions): SqlOutcome {
	const tokens = tokenize(sql);
	// One statement: trailing semicolons are fine, a second statement is not.
	while (tokens.at(-1)?.value === ';' && tokens.at(-1)?.kind === 'symbol') tokens.pop();
	const extra = tokens.find((t) => t.kind === 'symbol' && t.value === ';');
	if (extra)
		throw new SqlError('42601', 'cannot insert multiple commands into a prepared statement');
	const cur = new Cursor(sql, tokens);
	const first = cur.peek();
	if (!first)
		throw new SqlError('42601', 'syntax error at end of input', positionOf(sql, sql.length));
	if (first.kind === 'word' && first.value === 'select') return select(cur, catalog, options);
	if (first.kind === 'word' && WRITE_VERBS.has(first.value)) return write(cur, catalog, options);
	if (first.kind === 'word' && NOT_SUPPORTED.has(first.value)) {
		throw new SqlError(
			'0A000',
			`${first.value.toUpperCase()} is not supported by the development mock`,
			positionOf(sql, first.start)
		);
	}
	throw cur.syntaxError();
}
