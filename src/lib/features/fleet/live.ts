// Live data for the Servers area. Polling runs only while the page is visible: a hidden tab
// stops its timers entirely, and the next focus refetches once (refetchOnWindowFocus), which
// also restarts the interval. Queries are shared by key, so two views of the same data never
// poll twice, and `staleTime` below the interval keeps navigation from refetching in bursts.

/** Poll periods (ms). */
export const LIVE = {
	nodes: 5_000,
	node: 5_000,
	workloads: 5_000,
	overview: 10_000,
	/** "Waiting for the server" after a join command was shown. */
	joining: 3_000
} as const;

export type Visibility = () => boolean;

export const documentVisible: Visibility = () =>
	typeof document === 'undefined' || document.visibilityState !== 'hidden';

/**
 * `refetchInterval` for TanStack Query: `ms` while the document is visible, otherwise `false`
 * (no timer at all). Evaluated again after every fetch, so polling resumes after the refetch
 * that happens when the tab becomes visible again.
 */
export function liveInterval(ms: number, visible: Visibility = documentVisible) {
	return (): number | false => (visible() ? ms : false);
}

/** Options for a polled query: interval while visible, never in the background. */
export function live(ms: number, visible: Visibility = documentVisible) {
	return {
		refetchInterval: liveInterval(ms, visible),
		refetchIntervalInBackground: false,
		refetchOnWindowFocus: true,
		// Fresh enough that opening another view of the same data does not fetch again at once.
		staleTime: Math.max(0, ms - 1_000)
	} as const;
}
