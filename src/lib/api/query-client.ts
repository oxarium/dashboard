import { QueryClient } from '@tanstack/svelte-query';
import { ApiError } from './errors';

function shouldRetry(failureCount: number, error: unknown): boolean {
	if (!(error instanceof ApiError)) return false;
	// Retry only transient failures. 4xx answers are final.
	const transient = error.code === 'network' || error.status >= 500;
	return transient && failureCount < 2;
}

/** One client for the whole SPA (there is no server rendering, so no cross-request sharing). */
export const queryClient = new QueryClient({
	defaultOptions: {
		queries: {
			staleTime: 30_000,
			gcTime: 10 * 60_000,
			retry: shouldRetry,
			refetchOnWindowFocus: true
		},
		mutations: { retry: false }
	}
});
