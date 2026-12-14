import { goto } from '$app/navigation';
import { onSessionLost } from '#lib/api/client.js';
import { keys } from '#lib/api/keys.js';
import { queryClient } from '#lib/api/query-client.js';
import { resolvePath, to, withQuery } from '#lib/routes.js';
import { logout } from './api';
import { loginPathFor, safeNext } from './redirect';
import { sessionPanel } from './session-panel.svelte.js';

const resetters = new Set<() => void>();

/** Lets feature modules drop their in-memory state (secrets, drafts) on sign-out. */
export function onClientReset(reset: () => void): () => void {
	resetters.add(reset);
	return () => {
		resetters.delete(reset);
	};
}

/** Forget everything about the signed-in user that lives in memory. */
export function clearClientState(): void {
	sessionPanel.open = false;
	void queryClient.cancelQueries();
	queryClient.clear();
	for (const reset of resetters) reset();
}

const PUBLIC_PATHS = ['/login', '/setup', '/invite/'];
let leaving = false;

/** Ends the session, leaves the app shell, then drops all cached data. */
export async function signOut(next?: string): Promise<void> {
	leaving = true;
	try {
		await logout();
	} catch {
		// The session may already be gone; signing out locally is what matters.
	}
	const target = next ? safeNext(next, '') : '';
	await goto(target ? withQuery(to.login(), { next: target }) : to.login(), { replace: true });
	clearClientState();
	leaving = false;
}

/**
 * Wire the API client's 401 signal. Under an open page the sign-in panel covers it and the page
 * stays as it is (`SessionPanel`). With no page open yet there is nothing to keep: clear state,
 * go to login, then come back here.
 */
export function installSessionGuard(): void {
	onSessionLost(() => {
		const { pathname } = window.location;
		if (leaving || PUBLIC_PATHS.some((p) => pathname === p || pathname.startsWith(p))) return;
		if (queryClient.getQueryData(keys.me)) {
			sessionPanel.open = true;
			return;
		}
		leaving = true;
		const target = loginPathFor(window.location);
		const separator = target.includes('?') ? '&' : '?';
		void goto(resolvePath(`${target}${separator}expired=1`), { replace: true }).finally(() => {
			clearClientState();
			leaving = false;
		});
	});
	sessionPanel.installed = true;
}
