import { describeError, hasCode } from '#lib/api/errors.js';
import { failureOf } from '#lib/api/failure.js';
import { sessionPanel } from '#lib/features/auth/session-panel.svelte.js';
import { toast } from 'svelte-sonner';

/**
 * Says that an action outside a form failed. Red for what is broken; a plain note when nothing
 * is (no connection, a wait, a role); nothing when the session ended, the sign-in panel says it.
 */
export function toastFailure(error: unknown): void {
	// Declined to confirm the sign-in: the action did not happen, and that was the choice.
	if (hasCode(error, 'cancelled')) return;
	const failure = failureOf(error);
	if (failure.way === 'sign_in' && sessionPanel.installed) return;
	const say = failure.calm ? toast.message : toast.error;
	say(describeError(error));
}
