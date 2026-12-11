import type { Approval, ApprovalAction } from '#lib/api/types.js';
import { m } from '#lib/paraglide/messages.js';

export const APPROVAL_ACTION_LABEL: Record<ApprovalAction, () => string> = {
	'variable.set': m.approvals_action_set,
	'variable.delete': m.approvals_action_delete,
	'database.create': m.approvals_action_database_create,
	'database.backup': m.approvals_action_database_backup,
	'database.restore': m.approvals_action_database_restore,
	'database.credentials_rotate': m.approvals_action_database_credentials_rotate,
	'database.extension_add': m.approvals_action_database_extension_add,
	'database.extension_remove': m.approvals_action_database_extension_remove,
	'database.session': m.approvals_action_database_session,
	'database.query': m.approvals_action_database_query
};

/** Label for an action; one newer than this dashboard shows its code. */
export function approvalActionLabel(action: string): string {
	return APPROVAL_ACTION_LABEL[action as ApprovalAction]?.() ?? action;
}

/**
 * Approving these runs nothing: the requester retries once with `X-Approval-Id` within an hour.
 * Every other approval is applied by the server when approved.
 */
export function isRetryApproval(action: string): boolean {
	return action === 'database.session' || action === 'database.query';
}

/** The toast after a decision, worded for what the action is. */
export function decisionToast(approval: Pick<Approval, 'action' | 'resource'>, approved: boolean) {
	const key = approval.resource.key;
	if (approval.action.startsWith('variable.') && key) {
		return approved ? m.approvals_approved_toast({ key }) : m.approvals_rejected_toast({ key });
	}
	if (!approved) return m.approvals_rejected_generic();
	return isRetryApproval(approval.action)
		? m.approvals_approved_retry()
		: m.approvals_approved_applied();
}
