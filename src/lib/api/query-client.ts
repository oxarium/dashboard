import { QueryClient } from '@tanstack/svelte-query';
import { retryDelayMs, worthRetrying } from './failure';

/** One client for the whole SPA (there is no server rendering, so no cross-request sharing). */
export const queryClient = new QueryClient({
	defaultOptions: {
		queries: {
			staleTime: 30_000,
			gcTime: 10 * 60_000,
			retry: (failureCount, error) =>
				worthRetrying(failureCount, error, globalThis.navigator?.onLine !== false),
			retryDelay: (_, error) => retryDelayMs(error),
			refetchOnWindowFocus: true,
			// Offline, a request fails and the page says so; a paused request would leave a
			// skeleton with no word. The reads start again by themselves when the connection is
			// back (`refetchOnReconnect`, which is off by default in this mode).
			networkMode: 'always',
			refetchOnReconnect: 'always'
		},
		// A change is sent once. Offline it fails at once and the form keeps what was typed; it
		// must not wait and send itself later.
		mutations: { retry: false, networkMode: 'always' }
	}
});
