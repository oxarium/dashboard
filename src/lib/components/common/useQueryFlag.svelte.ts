import { goto } from '$app/navigation';
import { page } from '$app/state';
import type { ResolvedPathname } from '$app/types';

/**
 * Opens what the URL asks for with `?<name>=<value>`, then removes the parameter so reload or back
 * does not reopen it. `open` says whether it was for it; otherwise the parameter stays.
 */
export function consumeQuery(name: string, open: (value: string) => boolean): void {
	$effect(() => {
		const value = page.url.searchParams.get(name);
		if (!value || !open(value)) return;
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

/** The same for a dialog or sheet that is only opened: `?<name>=1` (used by the command palette). */
export function consumeQueryFlag(name: string, open: () => void): void {
	consumeQuery(name, (value) => {
		if (value !== '1') return false;
		open();
		return true;
	});
}
