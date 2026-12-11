import { hasCode } from '#lib/api/errors.js';
import { queryClient } from '#lib/api/query-client.js';
import { mfaEntryRedirect } from '#lib/features/account/mfa.js';
import { loginPathFor } from '#lib/features/auth/redirect.js';
import { onClientReset } from '#lib/features/auth/session.js';
import { meQuery } from '#lib/features/workspace/api.js';
import { to } from '#lib/routes.js';
import { redirect } from '@sveltejs/kit';
import type { LayoutLoad } from './$types';

/**
 * Sent to the TOTP setup once per tab session; after that they may browse (reads still work),
 * reloads included. Not a secret: only remembers that the prompt was shown.
 */
const PROMPTED_KEY = 'oxarium-mfa-prompted';
let prompted = readPrompted();
onClientReset(() => {
	prompted = false;
	try {
		sessionStorage.removeItem(PROMPTED_KEY);
	} catch {
		// Storage unavailable: the in-memory flag is enough.
	}
});

function readPrompted(): boolean {
	try {
		return sessionStorage.getItem(PROMPTED_KEY) === '1';
	} catch {
		return false;
	}
}

function markPrompted() {
	prompted = true;
	try {
		sessionStorage.setItem(PROMPTED_KEY, '1');
	} catch {
		// Storage unavailable: the in-memory flag is enough.
	}
}

export const load: LayoutLoad = async ({ url }) => {
	// `url.hash` is not available in load functions (SvelteKit throws in development).
	const location = { pathname: url.pathname, search: url.search, hash: '' };
	let me;
	try {
		me = await queryClient.ensureQueryData(meQuery());
	} catch (error) {
		if (hasCode(error, 'unauthenticated', 'session_expired')) redirect(307, loginPathFor(location));
		throw error;
	}
	const target = mfaEntryRedirect(me.account, location, prompted, to.security());
	if (target) markPrompted();
	if (target) redirect(307, target);
};
