// Shared by vite.config.ts and scripts/paraglide.mjs so type checks see the same runtime.
/** @type {import('@inlang/paraglide-js').CompilerOptions} */
export const paraglideOptions = {
	project: './project.inlang',
	outdir: './src/lib/paraglide',
	// Indonesian by default; the choice is kept in localStorage (`locale`), never in a cookie.
	strategy: ['localStorage', 'baseLocale'],
	localStorageKey: 'locale',
	emitTsDeclarations: true
};
