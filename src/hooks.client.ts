import { PUBLIC_API_MOCK, PUBLIC_API_URL } from '$app/env/public';
import type { ClientInit, HandleClientError } from '@sveltejs/kit/hooks';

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

/**
 * A request that was cancelled is not an error. Signing out cancels everything in flight, and that
 * includes the load of a page the router was preloading because the pointer rested on its link.
 * Everything else is logged as SvelteKit does by default.
 */
export const handleError: HandleClientError = ({ kind, error }) => {
	if (kind !== 'unknown') return;
	const cancelled = error instanceof Error && error.message === 'CancelledError';
	if (!cancelled) console.error(error);
};
