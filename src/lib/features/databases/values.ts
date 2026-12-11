// How query values are shown. Values come as JSON: numbers only for int2/int4/float4/float8,
// strings for everything else (int8 and numeric keep every digit, bytea is `\x…` hex, json is
// text). Nothing is ever parsed into HTML: Svelte renders these strings as text.
import type { QueryValue } from '#lib/api/types.js';

export type CellKind = 'null' | 'bool' | 'number' | 'text' | 'json' | 'bytes';

export type CellView = {
	kind: CellKind;
	/** One line, short enough to render cheaply in a grid cell. */
	text: string;
	/** The complete value as text (inspector, copy). */
	full: string;
};

/** Characters rendered inside a cell; the rest is reachable in the inspector. */
export const CELL_TEXT_MAX = 200;

const NUMERIC = new Set([
	'int2',
	'int4',
	'int8',
	'float4',
	'float8',
	'numeric',
	'decimal',
	'smallint',
	'integer',
	'bigint',
	'real',
	'double precision',
	'money',
	'oid'
]);

export function isNumericType(type: string): boolean {
	return NUMERIC.has(
		type
			.toLowerCase()
			.replace(/\(.*\)$/, '')
			.trim()
	);
}

const isJsonType = (type: string) => /^jsonb?$/i.test(type.trim());
const isByteaType = (type: string) => /^bytea$/i.test(type.trim());

/** Byte length of a `\x…` hex string. */
export function byteaLength(hex: string): number {
	return hex.startsWith('\\x') ? Math.floor((hex.length - 2) / 2) : hex.length;
}

/** "512 B", "1.2 KB", "3.4 MB" (decimal units, as people say file sizes). */
export function byteSize(count: number): string {
	if (count < 1000) return `${count} B`;
	if (count < 1_000_000) return `${(count / 1000).toFixed(1)} KB`;
	return `${(count / 1_000_000).toFixed(1)} MB`;
}

function oneLine(text: string): string {
	// Line breaks and tabs would break the row; show them as symbols, keep everything else.
	const flat = text.length > CELL_TEXT_MAX * 2 ? text.slice(0, CELL_TEXT_MAX * 2) : text;
	const shown = flat.replace(/\r\n|\r|\n/g, ' ↵ ').replace(/\t/g, ' ⇥ ');
	return shown.length > CELL_TEXT_MAX ? `${shown.slice(0, CELL_TEXT_MAX)}…` : shown;
}

export function cellView(value: QueryValue, type: string): CellView {
	if (value === null || value === undefined) return { kind: 'null', text: 'NULL', full: 'NULL' };
	if (typeof value === 'boolean') {
		const text = value ? 'true' : 'false';
		return { kind: 'bool', text, full: text };
	}
	if (typeof value === 'number') {
		const text = String(value);
		return { kind: 'number', text, full: text };
	}
	if (isByteaType(type) && value.startsWith('\\x')) {
		const head = value.length > 34 ? `${value.slice(0, 34)}…` : value;
		return { kind: 'bytes', text: `${head} (${byteSize(byteaLength(value))})`, full: value };
	}
	if (isJsonType(type)) return { kind: 'json', text: oneLine(value), full: value };
	if (isNumericType(type)) return { kind: 'number', text: value, full: value };
	return { kind: 'text', text: oneLine(value), full: value };
}

/**
 * Indents JSON text without parsing it into numbers, so large integers and exact decimals keep
 * every digit. Returns the input unchanged when it does not look like an object or array.
 */
export function prettyJson(raw: string, indent = '  '): string {
	const text = raw.trim();
	if (!text.startsWith('{') && !text.startsWith('[')) return raw;
	let out = '';
	let depth = 0;
	let inString = false;
	for (let i = 0; i < text.length; i++) {
		const char = text[i];
		if (inString) {
			out += char;
			if (char === '\\') {
				out += text[++i] ?? '';
			} else if (char === '"') inString = false;
			continue;
		}
		if (/\s/.test(char)) continue;
		const pad = () => `\n${indent.repeat(depth)}`;
		if (char === '"') {
			inString = true;
			out += char;
		} else if (char === '{' || char === '[') {
			const close = char === '{' ? '}' : ']';
			const next = text.slice(i + 1).trimStart()[0];
			if (next === close) {
				out += char + close;
				i = text.indexOf(close, i + 1);
				continue;
			}
			depth++;
			out += char + pad();
		} else if (char === '}' || char === ']') {
			depth = Math.max(0, depth - 1);
			out += pad() + char;
		} else if (char === ',') {
			out += char + pad();
		} else if (char === ':') {
			out += ': ';
		} else {
			out += char;
		}
	}
	return out;
}

/** Text for the inspector: indented JSON, otherwise the value as it is. */
export function inspectorText(value: QueryValue, type: string): string {
	const view = cellView(value, type);
	return view.kind === 'json' ? prettyJson(view.full) : view.full;
}

/** Rough column width in pixels from the header and a sample of values (no DOM measuring). */
export function columnWidth(name: string, type: string, sample: readonly CellView[]): number {
	const longest = sample.reduce((max, cell) => Math.max(max, cell.text.length), 0);
	const chars = Math.max(name.length + 2, Math.min(longest, 48), type.length);
	return Math.min(360, Math.max(72, Math.round(chars * 7.6 + 24)));
}
