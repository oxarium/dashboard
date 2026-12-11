import { goto } from '$app/navigation';
import { page } from '$app/state';
import type { ResolvedPathname } from '$app/types';

/**
 * Opens a dialog/sheet when the URL has `?<name>=1` (used by the command palette), then removes
 * the parameter so reload or back does not reopen it.
 */
export function consumeQueryFlag(name: string, open: () => void): void {
	$effect(() => {
		if (page.url.searchParams.get(name) !== '1') return;
		open();
		// eslint-disable-next-line svelte/prefer-svelte-reactivity -- a local copy, not state
		const url = new URL(page.url.href);
		url.searchParams.delete(name);
		// The current page's own path, so it is already resolved (base path included).
		const target = (url.pathname + url.search + url.hash) as ResolvedPathname;
		void goto(target, {
			replace: true,
			shallow: true
		});
	});
}
