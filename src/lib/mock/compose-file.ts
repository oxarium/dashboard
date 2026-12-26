// A small reader for docker-compose files, for the mock alone: the catalogue's own files and what
// somebody types into the editor. Block maps and lists, quoted and plain scalars, `[a, b]`,
// `{ a: b }`, `|` and `>`, anchors and merges. The server reads the real thing, by Docker Compose's
// rules.

export type Scalar = { kind: 'scalar'; value: string; line: number };
export type Entry = { key: string; line: number; value: YamlNode };
export type YamlMap = { kind: 'map'; entries: Entry[]; line: number };
export type YamlList = { kind: 'list'; items: YamlNode[]; line: number };
export type YamlNode = Scalar | YamlMap | YamlList;

export class ComposeError extends Error {
	constructor(
		readonly line: number,
		readonly column: number,
		message: string
	) {
		super(message);
	}
}

type Line = { indent: number; text: string; no: number };

const KEY = /^("(?:[^"\\]|\\.)*"|'[^']*'|[^\s"'[{#&*!|>%@`-][^:]*?|-[^\s:][^:]*?)\s*:(?:\s+(.*))?$/;

/** A plain scalar ends where ` #` begins a comment; inside quotes it does not. */
function uncommented(text: string): string {
	let quote = '';
	for (let i = 0; i < text.length; i += 1) {
		const char = text[i];
		if (quote) {
			if (char === quote) quote = '';
		} else if ((char === '"' || char === "'") && (i === 0 || /[\s[{,:]/.test(text[i - 1])))
			quote = char;
		else if (char === '#' && (i === 0 || /\s/.test(text[i - 1]))) return text.slice(0, i).trimEnd();
	}
	return text.trimEnd();
}

function unquoted(text: string, line: Line): string {
	const quote = text[0];
	if (quote !== '"' && quote !== "'") return text;
	if (text.length < 2 || !text.endsWith(quote))
		throw new ComposeError(line.no, line.indent + 1, 'this quote is not closed');
	const inner = text.slice(1, -1);
	return quote === "'"
		? inner.replaceAll("''", "'")
		: inner.replace(/\\(.)/g, (_, char: string) => (char === 'n' ? '\n' : char));
}

/** The parts of `a, "b, c", d`. */
function parts(text: string): string[] {
	const out: string[] = [];
	let quote = '';
	let from = 0;
	for (let i = 0; i <= text.length; i += 1) {
		const char = text[i];
		if (quote) {
			if (char === quote) quote = '';
		} else if (char === '"' || char === "'") quote = char;
		else if (char === ',' || char === undefined) {
			const part = text.slice(from, i).trim();
			if (part) out.push(part);
			from = i + 1;
		}
	}
	return out;
}

/** The document as a tree in which everything knows its line. Throws `ComposeError`. */
export function readYaml(source: string): YamlMap {
	const lines: Line[] = [];
	source.split('\n').forEach((raw, i) => {
		const text = raw.trimStart();
		if (!text.trim() || text.startsWith('#') || text.trim() === '---') return;
		const lead = raw.slice(0, raw.length - text.length);
		if (lead.includes('\t'))
			throw new ComposeError(i + 1, lead.indexOf('\t') + 1, 'a tab cannot indent a line');
		lines.push({ indent: lead.length, text: text.trimEnd(), no: i + 1 });
	});
	let at = 0;
	const anchors = new Map<string, YamlNode>();

	const isItem = (line: Line) => /^-(\s|$)/.test(line.text);

	function flow(text: string, line: Line): YamlNode {
		if (text.startsWith('[')) {
			if (!text.endsWith(']'))
				throw new ComposeError(line.no, line.indent + 1, 'this list is not closed');
			const items = parts(text.slice(1, -1)).map((part) => flow(part, line));
			return { kind: 'list', items, line: line.no };
		}
		if (text.startsWith('{')) {
			if (!text.endsWith('}'))
				throw new ComposeError(line.no, line.indent + 1, 'this map is not closed');
			const entries = parts(text.slice(1, -1)).map((part): Entry => {
				const pair = KEY.exec(part);
				if (!pair) throw new ComposeError(line.no, line.indent + 1, 'expected "key: value"');
				return {
					key: unquoted(pair[1], line),
					line: line.no,
					value: flow(pair[2] ?? '', line)
				};
			});
			return { kind: 'map', entries, line: line.no };
		}
		return { kind: 'scalar', value: unquoted(text, line), line: line.no };
	}

	/** What stands after `key:` or `-`, on its line and on the deeper ones under it. */
	function value(text: string, indent: number, line: Line): YamlNode {
		const anchor = /^&([\w-]+)(?:\s+(.*))?$/.exec(uncommented(text));
		if (anchor) {
			const node = value(anchor[2] ?? '', indent, line);
			anchors.set(anchor[1], node);
			return node;
		}
		const rest = uncommented(text);
		if (rest.startsWith('*')) {
			const node = anchors.get(rest.slice(1));
			if (!node) throw new ComposeError(line.no, line.indent + 1, `nothing is named ${rest}`);
			return node;
		}
		if (/^[|>][+-]?\d*$/.test(rest)) {
			const kept: string[] = [];
			while (at < lines.length && lines[at].indent > indent) kept.push(lines[at++].text);
			return { kind: 'scalar', value: kept.join(rest[0] === '|' ? '\n' : ' '), line: line.no };
		}
		if (rest !== '') {
			let whole = rest;
			// A list or a sentence may go on over the next lines; `key: value` under a value may not.
			const open = /^[[{]/.test(rest);
			while (at < lines.length && lines[at].indent > indent) {
				const next = lines[at];
				if (!open && (KEY.test(next.text) || isItem(next)))
					throw new ComposeError(
						next.no,
						next.indent + 1,
						'a value already stands on the line above'
					);
				whole += ` ${uncommented(next.text)}`;
				at += 1;
			}
			if (open && lines[at]?.indent === indent && /^[\]}]$/.test(lines[at].text))
				whole += lines[at++].text;
			return flow(whole, line);
		}
		const next = lines[at];
		if (next && next.indent > indent) return block(next.indent);
		// `key:` with its list at the same depth, as Compose files often have it.
		if (next && next.indent === indent && isItem(next) && !isItem(line)) return list(indent);
		return { kind: 'scalar', value: '', line: line.no };
	}

	function list(indent: number): YamlList {
		const node: YamlList = { kind: 'list', items: [], line: lines[at].no };
		while (at < lines.length && lines[at].indent === indent && isItem(lines[at])) {
			const line = lines[at];
			const rest = line.text.slice(1).trimStart();
			const inner = indent + line.text.length - rest.length;
			if (KEY.test(rest) && !/^["'].*["']$/.test(rest)) {
				lines[at] = { indent: inner, text: rest, no: line.no };
				node.items.push(map(inner));
			} else {
				at += 1;
				node.items.push(value(rest, indent, line));
			}
		}
		return node;
	}

	function map(indent: number): YamlMap {
		const node: YamlMap = { kind: 'map', entries: [], line: lines[at].no };
		while (at < lines.length && lines[at].indent === indent && !isItem(lines[at])) {
			const line = lines[at];
			const pair = KEY.exec(line.text);
			if (!pair) throw new ComposeError(line.no, indent + 1, 'expected "key: value"');
			const key = unquoted(pair[1], line);
			if (node.entries.some((entry) => entry.key === key))
				throw new ComposeError(line.no, indent + 1, `"${key}" stands here twice`);
			at += 1;
			const held = value(pair[2] ?? '', indent, line);
			if (key !== '<<') node.entries.push({ key, line: line.no, value: held });
			else if (held.kind === 'map')
				node.entries.push(
					...held.entries.filter((one) => !node.entries.some((own) => own.key === one.key))
				);
		}
		const next = lines[at];
		if (next && next.indent > indent)
			throw new ComposeError(next.no, next.indent + 1, 'this line is indented too far');
		return node;
	}

	function block(indent: number): YamlNode {
		return isItem(lines[at]) ? list(indent) : map(indent);
	}

	if (lines.length === 0) throw new ComposeError(1, 1, 'the file is empty');
	const root = block(lines[0].indent);
	const left = lines[at];
	if (left) throw new ComposeError(left.no, left.indent + 1, 'this line fits no level above it');
	if (root.kind !== 'map') throw new ComposeError(1, 1, 'expected "services:"');
	return root;
}

export const entry = (node: YamlNode | undefined, key: string): Entry | undefined =>
	node?.kind === 'map' ? node.entries.find((one) => one.key === key) : undefined;

export const scalar = (node: YamlNode | undefined): string =>
	node?.kind === 'scalar' ? node.value : '';

/** The names or `KEY=value` lines of something that may be a list or a map. */
export function pairs(node: YamlNode | undefined): { key: string; value: string; line: number }[] {
	if (node?.kind === 'map')
		return node.entries.map((one) => ({ key: one.key, value: scalar(one.value), line: one.line }));
	if (node?.kind !== 'list') return [];
	return node.items.map((item) => {
		const text = scalar(item);
		const cut = text.indexOf('=');
		return cut < 0
			? { key: text, value: '', line: item.line }
			: { key: text.slice(0, cut), value: text.slice(cut + 1), line: item.line };
	});
}

/** Every `${NAME}` of the text, with its default when it has one. `$$` is a dollar sign. */
export function placeholders(
	source: string
): { name: string; default: string | null; must: string | null }[] {
	const found = new Map<string, { default: string | null; must: string | null }>();
	const text = source.replace(/^\s*#.*$/gm, '').replaceAll('$$', '');
	for (const [, name, usual, must, short] of text.matchAll(
		/\$\{([A-Za-z_]\w*)(?::?-((?:[^{}]|\{[^}]*\})*)|:?\?([^}]*)|[^}]*)\}|\$([A-Za-z_]\w*)/g
	)) {
		const key = (name ?? short)!;
		const known = found.get(key);
		found.set(key, { default: known?.default ?? usual ?? null, must: known?.must ?? must ?? null });
	}
	return [...found].map(([name, how]) => ({ name, ...how }));
}
