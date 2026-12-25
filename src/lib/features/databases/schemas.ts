/**
 * The order people look for their tables in: their own schemas first, `public` before the others,
 * and the platform's, which nobody changes, last. The server lists all of them by name.
 */
export function ownFirst<S extends { name: string; locked: boolean }>(schemas: readonly S[]): S[] {
	const rank = (schema: S) => (schema.locked ? 2 : schema.name === 'public' ? 0 : 1);
	return [...schemas].sort((a, b) => rank(a) - rank(b));
}
