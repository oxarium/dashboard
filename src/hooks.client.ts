import { PUBLIC_API_MOCK, PUBLIC_API_URL } from '$app/env/public';
import type { ClientInit, HandleClientError } from '@sveltejs/kit/hooks';
import { ApiError } from '#lib/api/errors.js';
import { failureOf } from '#lib/api/failure.js';

/**
 * Runs before the router and any load function. In mock builds this installs the in-browser API
 * so that no request can race it. In production builds PUBLIC_API_MOCK is inlined as '' and the
 * mock module is replaced by a stub (vite.config.ts), so nothing of it ships.
 */
export const init: ClientInit = async () => {
	if (!PUBLIC_API_MOCK) return;
	const { installMock } = await import('#lib/mock/index.js');
	const cleaned = installMock(PUBLIC_API_URL, new URL(location.href));
	// `?mock=demo|reset` was consumed: drop it from the address bar before the router reads it.
	if (cleaned)
		history.replaceState(history.state, '', cleaned.pathname + cleaned.search + cleaned.hash);
};

const SESSION_GONE = new Set(['unauthenticated', 'session_expired']);

/**
 * Signing out is not an error. It cancels everything in flight, and that includes the load of a
 * page the router was preloading because the pointer rested on its link; a preload that starts
 * a moment later is answered "sign in first" instead. The API client already sends the person to
 * the sign-in page for that answer. Everything else is logged as SvelteKit does by default.
 *
 * A page that could not load because an API call failed says that call's own sentence and
 * offers its way forward (`+error.svelte`), like a failed read inside a page.
 */
export const handleError: HandleClientError = ({ kind, error }) => {
	const failed =
		error instanceof ApiError ? { message: error.message, way: failureOf(error).way } : undefined;
	if (kind !== 'unknown') return failed;
	const cancelled = error instanceof Error && error.message === 'CancelledError';
	const code = (error as { code?: unknown } | null)?.code;
	const signedOut = typeof code === 'string' && SESSION_GONE.has(code);
	if (!cancelled && !signedOut) console.error(error);
	return failed;
};
