// Two-step verification requirement (contract README "Two-step verification", WS-04).
// Owners, admins and operators without TOTP can read everything but every change answers
// `403 mfa_setup_required`. Pure logic here; the shell wires it to navigation and dialogs.
import type { Account } from '#lib/api/types.js';
import { safeNext } from '#lib/features/auth/redirect.js';

type MfaFlags = Pick<Account, 'mfa_required' | 'mfa_enabled'>;

/** True while the account must turn on two-step verification before it can change anything. */
export function mfaPending(account: MfaFlags | null | undefined): boolean {
	return Boolean(account?.mfa_required && !account.mfa_enabled);
}

type Location = { pathname: string; search: string; hash: string };

/**
 * Where to send someone who enters the signed-in app while setup is pending: the security
 * page (TOTP setup already open), carrying the page they wanted as `next`. Only once per tab
 * session (`prompted`), so they can still browse afterwards. `null` means "stay".
 */
export function mfaEntryRedirect(
	account: MfaFlags | null | undefined,
	location: Location,
	prompted: boolean,
	securityPath: string
): string | null {
	if (!mfaPending(account) || prompted) return null;
	if (location.pathname === securityPath) return null;
	const next = safeNext(location.pathname + location.search + location.hash, '');
	return next ? `${securityPath}?next=${encodeURIComponent(next)}` : securityPath;
}

/** Validated page to return to after setup, or null when there is none. */
export function resumeTarget(next: string | null | undefined, securityPath: string): string | null {
	const target = safeNext(next, '');
	if (!target || target.split(/[?#]/)[0] === securityPath) return null;
	return target;
}

// ------------------------------------------------------------------ "setup finished" signal

const enabledListeners = new Set<() => void>();

/** Runs `listener` once, the next time two-step verification is turned on. */
export function onceMfaEnabled(listener: () => void): () => void {
	const wrapped = () => {
		enabledListeners.delete(wrapped);
		listener();
	};
	enabledListeners.add(wrapped);
	return () => enabledListeners.delete(wrapped);
}

/** Called after a successful enrollment: stale "turn it on first" errors clear themselves. */
export function notifyMfaEnabled(): void {
	for (const listener of [...enabledListeners]) listener();
}
