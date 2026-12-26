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
