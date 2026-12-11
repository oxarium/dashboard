import { describeError, hasCode } from '#lib/api/errors.js';
import { toast } from 'svelte-sonner';

/**
 * Error toast for one-click actions (cordon, restart, …). `mfa_setup_required` is skipped: the
 * shell already opens the two-step setup for it, and a second message would only repeat it.
 * `conflict` is the copy for a `409 conflict` when the context says what it means (e.g. a node
 * transition that no longer fits the node's state).
 */
export function actionFailed(error: unknown, copy: { conflict?: string } = {}): void {
	if (hasCode(error, 'mfa_setup_required')) return;
	toast.error(copy.conflict && hasCode(error, 'conflict') ? copy.conflict : describeError(error));
}
