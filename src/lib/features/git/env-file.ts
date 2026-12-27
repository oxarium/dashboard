const LINE = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]{0,127})\s*=(\s*)(.*)$/;
const ESCAPED: Record<string, string> = { n: '\n', r: '\r', t: '\t' };

/** From its opening quote on: what stands between the quotes, or null while they are not closed. */
function quoted(text: string): string | null {
	const quote = text[0];
	const end = quote === '"' ? /^"((?:[^"\\]|\\[^])*)"\s*(?:#.*)?$/ : null;
	const found = end
		? end.exec(text)
		: new RegExp(`^${quote}([^${quote}]*)${quote}\\s*(?:#.*)?$`).exec(text);
	if (!found) return null;
	const value = found[1];
	return quote === '"' ? value.replace(/\\([^])/g, (_, c: string) => ESCAPED[c] ?? c) : value;
}

/**
 * The lines of a `.env` file: comments and empty lines go, a value in quotes may run over
 * several lines, and of a name that comes twice the last one counts. `bad` is the first line
 * that is none of it, counted from 1.
 */
export function readEnvFile(text: string): { values: Map<string, string>; bad: number | null } {
	const values = new Map<string, string>();
	const lines = text.split(/\r?\n/);
	for (let at = 0; at < lines.length; at += 1) {
		const line = lines[at];
		if (/^\s*(?:#|$)/.test(line)) continue;
		const found = LINE.exec(line);
		if (!found) return { values, bad: at + 1 };
		const [, key, gap, rest] = found;
		if (!/^["'`]/.test(rest)) {
			// A `#` begins a comment after a space only: `COLOUR=#c65129` keeps its value.
			values.set(key, (gap + rest).replace(/\s+#.*$/, '').trim());
			continue;
		}
		let whole = rest;
		let value = quoted(whole);
		let next = at;
		while (value === null && next + 1 < lines.length) {
			next += 1;
			whole += `\n${lines[next]}`;
			value = quoted(whole);
		}
		if (value === null) return { values, bad: at + 1 };
		values.set(key, value);
		at = next;
	}
	return { values, bad: null };
}
