import { describe, expect, it } from 'vitest';
import { indent, markRange, newline, outdent } from './editor';
import { lineColumn, positionToOffset, sqlErrorText } from './sql-errors';
import { checkGrants, grantSummary, toGrants } from './grants';

describe('editor keys', () => {
	it('Tab inserts two spaces at the caret or replaces a one-line selection', () => {
		expect(indent('SELECT', 0, 0)).toEqual({ text: '  SELECT', start: 2, end: 2 });
		expect(indent('SELECT x', 7, 8)).toEqual({ text: 'SELECT   ', start: 9, end: 9 });
	});

	it('Tab indents every selected line', () => {
		const text = 'a\nb\nc';
		expect(indent(text, 0, 3)).toEqual({ text: '  a\n  b\nc', start: 2, end: 7 });
		// A selection ending right after a newline leaves the next line alone.
		expect(indent(text, 0, 2).text).toBe('  a\nb\nc');
	});

	it('Shift+Tab outdents up to two spaces', () => {
		expect(outdent('    a\n  b\nc', 0, 9)).toEqual({ text: '  a\nb\nc', start: 0, end: 5 });
		expect(outdent('  a', 3, 3)).toEqual({ text: 'a', start: 1, end: 1 });
		expect(outdent('a', 1, 1)).toEqual({ text: 'a', start: 1, end: 1 });
	});

	it('Enter keeps the indentation', () => {
		expect(newline('  SELECT', 8, 8)).toEqual({ text: '  SELECT\n  ', start: 11, end: 11 });
		expect(newline('x', 1, 1).text).toBe('x\n');
	});

	it('marks the word at an error, or one character', () => {
		expect(markRange('SELEC 1', 0)).toEqual({ start: 0, end: 5 });
		expect(markRange('SELECT * FORM t', 9)).toEqual({ start: 9, end: 13 });
		expect(markRange('a + )', 4)).toEqual({ start: 4, end: 5 });
		expect(markRange('abc', 99)).toEqual({ start: 3, end: 3 });
	});
});

describe('error positions', () => {
	it('converts Postgres character positions to string offsets', () => {
		expect(positionToOffset('SELECT x', 8)).toBe(7);
		// An emoji is one character for Postgres, two UTF-16 units here.
		expect(positionToOffset("SELECT '😀', x", 13)).toBe(13);
		expect(positionToOffset('abc', 1)).toBe(0);
		expect(positionToOffset('abc', 99)).toBe(3);
	});

	it('reports line and column', () => {
		expect(lineColumn('SELECT\n  1 +\nFORM', 15)).toEqual({ line: 3, column: 2 });
		expect(lineColumn('SELECT 1', 1)).toEqual({ line: 1, column: 1 });
	});

	it('has our own sentence for common SQLSTATEs and a generic one otherwise', () => {
		const generic = sqlErrorText(undefined);
		expect(sqlErrorText('42601')).not.toBe(generic);
		expect(sqlErrorText('25006')).not.toBe(generic);
		expect(sqlErrorText('08006')).toBe(sqlErrorText('08003'));
		expect(sqlErrorText('XX000')).toBe(generic);
	});
});

describe('workspace grants', () => {
	it('validates each row', () => {
		const errors = checkGrants([
			{ id: 1, table: 'orders', privileges: ['select'] },
			{ id: 2, table: 'Orders', privileges: ['select'] },
			{ id: 3, table: 'orders', privileges: ['insert'] },
			{ id: 4, table: '', privileges: [] },
			{ id: 5, table: 'x'.repeat(64), privileges: ['delete'] }
		]);
		expect(errors.get(1)).toBeUndefined();
		expect(errors.get(2)).toEqual({ table: 'invalid' });
		expect(errors.get(3)).toEqual({ table: 'duplicate' });
		expect(errors.get(4)).toEqual({ table: 'required', privileges: 'required' });
		expect(errors.get(5)).toEqual({ table: 'invalid' });
	});

	it('sends trimmed rows with privileges in a stable order', () => {
		expect(toGrants([{ id: 1, table: ' orders ', privileges: ['delete', 'select'] }])).toEqual([
			{ schema: 'shared', table: 'orders', privileges: ['select', 'delete'] }
		]);
		expect(
			grantSummary({ schema: 'shared', table: 'orders', privileges: ['update', 'select'] })
		).toBe('orders (select, update)');
	});
});
