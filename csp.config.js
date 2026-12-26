// Single source of truth for the Content Security Policy.
// - `vite.config.ts` feeds it to SvelteKit (`csp`, hash mode), which writes it as a <meta> tag into
//   the SPA shell and adds the sha256 hash of its inline bootstrap script.
// - `scripts/postbuild.mjs` copies the exact same policy (hashes included) into `build/_headers`
//   and adds the directives that only work as a response header (`frame-ancestors`).

/** @typedef {NonNullable<NonNullable<import('@sveltejs/kit/vite').Config['csp']>['directives']>} Directives */
/** @typedef {NonNullable<Directives['connect-src']>} Sources */

/**
 * Turns `PUBLIC_API_URL` into a CSP source. Empty means "same origin" (`'self'` covers it).
 * @param {string | undefined} apiUrl
 * @returns {Sources}
 */
export function apiSources(apiUrl) {
	if (!apiUrl) return [];
	const url = new URL(apiUrl);
	if (url.protocol !== 'https:' && url.hostname !== 'localhost' && url.hostname !== '127.0.0.1') {
		throw new Error(`PUBLIC_API_URL must use https (got ${url.origin})`);
	}
	return /** @type {Sources} */ ([url.origin]);
}

/**
 * The API's sources and the same places for a WebSocket (the terminal): a policy that names
 * `https://api.example.com` does not cover `wss://` there, while `'self'` covers both.
 * @param {string | undefined} apiUrl
 * @returns {Sources}
 */
function connectSources(apiUrl) {
	const sources = apiSources(apiUrl);
	return /** @type {Sources} */ ([
		...sources,
		...sources.map((source) => source.replace(/^http/, 'ws'))
	]);
}

/**
 * @param {{ apiUrl?: string }} options
 * @returns {Directives}
 */
export function cspDirectives({ apiUrl }) {
	return {
		'default-src': ['none'],
		'script-src': ['self'],
		'style-src': ['self'],
		// Positioning of popovers/tooltips (Floating UI) and toasts is written to `style` attributes.
		// Scripts stay strict; only attribute styles are allowed inline.
		'style-src-attr': ['unsafe-inline'],
		// `blob:` is for files the page fetched itself through the API and shows from memory (a
		// payment's proof of transfer); the API's own origin for the logos of the app store. No
		// other origin may be an image source.
		'img-src': ['self', 'data:', 'blob:', ...apiSources(apiUrl)],
		'font-src': ['self'],
		'connect-src': ['self', ...connectSources(apiUrl)],
		'manifest-src': ['self'],
		'base-uri': ['none'],
		'form-action': ['self'],
		'object-src': ['none'],
		'require-trusted-types-for': ['script'],
		'trusted-types': ['svelte-trusted-html']
	};
}

/** Directives that are ignored in a <meta> policy and therefore only live in the HTTP header. */
export const headerOnlyDirectives = ["frame-ancestors 'none'"];
