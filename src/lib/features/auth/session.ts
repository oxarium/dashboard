import { goto } from '$app/navigation';
import { onSessionLost } from '#lib/api/client.js';
import { queryClient } from '#lib/api/query-client.js';
import { resolvePath, to, withQuery } from '#lib/routes.js';
import { logout } from './api';
import { loginPathFor, safeNext } from './redirect';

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

/** Wire the API client's 401 signal to "clear state, go to login, then come back here". */
export function installSessionGuard(): void {
	onSessionLost(() => {
		const { pathname } = window.location;
		if (leaving || PUBLIC_PATHS.some((p) => pathname === p || pathname.startsWith(p))) return;
		leaving = true;
		const target = loginPathFor(window.location);
		const separator = target.includes('?') ? '&' : '?';
		void goto(resolvePath(`${target}${separator}expired=1`), { replace: true }).finally(() => {
			clearClientState();
			leaving = false;
		});
	});
}
