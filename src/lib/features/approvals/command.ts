/** What nobody sees, or takes for a plain space: control and direction marks, other blanks. */
const HIDDEN = /[\p{C}\p{Z}]/gu;
/**
 * A text with everything written out that hides in it, as `\u{202e}`: a mark that turns the
 * direction around makes a line read as another one than the one that runs.
 */
export const visible = (text: string): string =>
	text.replace(HIDDEN, (mark) =>
		mark === ' ' || mark === '\n' || mark === '\t'
			? mark
			: `\\u{${mark.codePointAt(0)!.toString(16)}}`
	);

/** A word that a shell reads as it stands. */
const PLAIN = /^[\w@%+=:,./-]+$/;

/**
 * A command's words as one line that a shell would read the same way, so that nobody takes one
 * word with a space in it for two, or an empty one for none.
 */
export function commandLine(words: readonly string[]): string {
	return words
		.map((word) => (PLAIN.test(word) ? word : `'${word.replaceAll("'", `'\\''`)}'`))
		.join(' ');
}
