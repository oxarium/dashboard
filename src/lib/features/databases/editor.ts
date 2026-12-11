// Text editing for the SQL editor (a plain textarea): indentation and the error marker. Pure
// functions over (text, selection) so they are easy to test.

export const INDENT = '  ';

export type Edit = { text: string; start: number; end: number };

/** Start offsets of the lines touched by [start, end). */
function lineStarts(text: string, start: number, end: number): number[] {
	const first = text.lastIndexOf('\n', start - 1) + 1;
	const starts = [first];
	// A selection that ends right after a newline does not include the next line.
	const last = end > start && text[end - 1] === '\n' ? end - 1 : end;
	for (let i = text.indexOf('\n', first); i !== -1 && i < last; i = text.indexOf('\n', i + 1)) {
		starts.push(i + 1);
	}
	return starts;
}

/** Tab: two spaces at the caret, or every selected line indented. */
export function indent(text: string, start: number, end: number): Edit {
	if (start === end || !text.slice(start, end).includes('\n')) {
		return {
			text: text.slice(0, start) + INDENT + text.slice(end),
			start: start + INDENT.length,
			end: start + INDENT.length
		};
	}
	const starts = lineStarts(text, start, end);
	let out = text;
	for (const at of [...starts].reverse()) out = out.slice(0, at) + INDENT + out.slice(at);
	return { text: out, start: start + INDENT.length, end: end + INDENT.length * starts.length };
}

/** Shift+Tab: up to two leading spaces removed from every touched line. */
export function outdent(text: string, start: number, end: number): Edit {
	const starts = lineStarts(text, start, end);
	let out = text;
	let removedBeforeStart = 0;
	let removedTotal = 0;
	for (const at of [...starts].reverse()) {
		const match = /^ {1,2}|^\t/.exec(out.slice(at));
		if (!match) continue;
		const count = match[0].length;
		out = out.slice(0, at) + out.slice(at + count);
		removedTotal += count;
		if (at < start) removedBeforeStart += Math.min(count, start - at);
	}
	return {
		text: out,
		start: Math.max(starts[0], start - removedBeforeStart),
		end: Math.max(starts[0], end - removedTotal)
	};
}

/** Enter: a new line with the current line's indentation. */
export function newline(text: string, start: number, end: number): Edit {
	const lineStart = text.lastIndexOf('\n', start - 1) + 1;
	const leading = /^[ \t]*/.exec(text.slice(lineStart, start))![0];
	const insert = `\n${leading}`;
	return {
		text: text.slice(0, start) + insert + text.slice(end),
		start: start + insert.length,
		end: start + insert.length
	};
}

/** The text to mark at an error offset: the word there, or one character (a space at the end). */
export function markRange(text: string, offset: number): { start: number; end: number } {
	const at = Math.min(Math.max(0, offset), text.length);
	const word = /^[\p{L}\p{N}_$"]+/u.exec(text.slice(at));
	if (word) return { start: at, end: at + word[0].length };
	return { start: at, end: Math.min(text.length, at + 1) };
}
