import { describe, expect, it } from 'vitest';
import {
	byteaLength,
	byteSize,
	CELL_TEXT_MAX,
	cellView,
	columnWidth,
	inspectorText,
	isNumericType,
	prettyJson
} from './values';

describe('cellView', () => {
	it('shows NULL distinctly from the text "NULL"', () => {
		expect(cellView(null, 'text')).toEqual({ kind: 'null', text: 'NULL', full: 'NULL' });
		expect(cellView('NULL', 'text').kind).toBe('text');
	});

	it('shows booleans and JSON numbers as they are', () => {
		expect(cellView(true, 'bool').text).toBe('true');
		expect(cellView(false, 'bool').text).toBe('false');
		expect(cellView(42, 'int4')).toMatchObject({ kind: 'number', text: '42' });
		expect(cellView(-0.5, 'float8').text).toBe('-0.5');
	});

	it('keeps int8 and numeric strings exactly (no float rounding)', () => {
		const big = '9223372036854775807';
		expect(cellView(big, 'int8')).toEqual({ kind: 'number', text: big, full: big });
		expect(Number(big).toString()).not.toBe(big);
		const exact = '12345678901234567890.000000000000000001';
		expect(cellView(exact, 'numeric').text).toBe(exact);
		expect(cellView('1.10', 'numeric(10,2)').text).toBe('1.10');
	});

	it('summarises bytea and keeps the whole value for copying', () => {
		const hex = `\\x${'ab'.repeat(2048)}`;
		const view = cellView(hex, 'bytea');
		expect(view.kind).toBe('bytes');
		expect(view.text).toMatch(/^\\xabab.*… \(2\.0 KB\)$/);
		expect(view.full).toBe(hex);
		expect(cellView('\\x', 'bytea').text).toBe('\\x (0 B)');
	});

	it('flattens JSON to one line in the grid and indents it in the inspector', () => {
		const json = '{"a":1,"b":[true,null],"c":{"d":"x"}}';
		expect(cellView(json, 'jsonb')).toMatchObject({ kind: 'json', text: json });
		expect(inspectorText(json, 'jsonb')).toBe(
			'{\n  "a": 1,\n  "b": [\n    true,\n    null\n  ],\n  "c": {\n    "d": "x"\n  }\n}'
		);
	});

	it('marks line breaks and tabs instead of breaking the row', () => {
		expect(cellView('a\nb\r\nc\td', 'text').text).toBe('a ↵ b ↵ c ⇥ d');
		expect(cellView('a\nb', 'text').full).toBe('a\nb');
	});

	it('cuts long values in the grid only', () => {
		const long = 'x'.repeat(10_000);
		const view = cellView(long, 'text');
		expect(view.text.length).toBe(CELL_TEXT_MAX + 1);
		expect(view.text.endsWith('…')).toBe(true);
		expect(view.full).toBe(long);
	});

	it('never interprets markup', () => {
		const html = '<img src=x onerror=alert(1)>';
		expect(cellView(html, 'text').text).toBe(html);
		expect(cellView('=HYPERLINK("http://x")', 'text').text).toBe('=HYPERLINK("http://x")');
	});
});

describe('prettyJson', () => {
	it('keeps big numbers and escapes untouched', () => {
		expect(prettyJson('{"n":123456789012345678901234567890}')).toBe(
			'{\n  "n": 123456789012345678901234567890\n}'
		);
		expect(prettyJson('["a\\"b,c:{"]')).toBe('[\n  "a\\"b,c:{"\n]');
	});

	it('leaves empty containers and scalars alone', () => {
		expect(prettyJson('{"a":{},"b":[]}')).toBe('{\n  "a": {},\n  "b": []\n}');
		expect(prettyJson('"text"')).toBe('"text"');
		expect(prettyJson('42')).toBe('42');
	});
});

describe('helpers', () => {
	it('knows numeric types', () => {
		for (const type of ['int2', 'int4', 'int8', 'numeric', 'numeric(12,2)', 'float8', 'BIGINT']) {
			expect(isNumericType(type), type).toBe(true);
		}
		for (const type of ['text', 'uuid', 'timestamptz', 'jsonb']) {
			expect(isNumericType(type), type).toBe(false);
		}
	});

	it('counts bytea bytes and formats sizes', () => {
		expect(byteaLength('\\x00ff10')).toBe(3);
		expect(byteSize(999)).toBe('999 B');
		expect(byteSize(1500)).toBe('1.5 KB');
		expect(byteSize(2_500_000)).toBe('2.5 MB');
	});

	it('sizes columns within bounds without measuring the DOM', () => {
		const narrow = columnWidth('id', 'int4', [cellView(1, 'int4')]);
		const wide = columnWidth('note', 'text', [cellView('x'.repeat(500), 'text')]);
		expect(narrow).toBeGreaterThanOrEqual(72);
		expect(wide).toBeLessThanOrEqual(360);
		expect(wide).toBeGreaterThan(narrow);
	});
});
