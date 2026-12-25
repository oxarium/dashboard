import type { Approval, ApprovalAction } from '#lib/api/types.js';
import type { DataApiSetting } from '#lib/features/data-api/api.js';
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
	'database.query': m.approvals_action_database_query,
	'database.migration': m.approvals_action_database_migration,
	'deployment.release': m.approvals_action_deployment_release,
	'service.update': m.approvals_action_service_update,
	'service.remove': m.approvals_action_service_remove,
	'service.run': m.approvals_action_service_run
};

/** Actions of the contract drafts (iterations 5 and 8), not yet in the released schema. */
const DRAFT_ACTION_LABEL: Record<string, () => string> = {
	'user.ban': m.approvals_action_user_ban,
	'user.unban': m.approvals_action_user_unban,
	'migration.cutover': m.approvals_action_migration_cutover,
	'data_api.update': m.approvals_action_data_api_update
};

/** Label for an action; one newer than this dashboard shows its code. */
export function approvalActionLabel(action: string): string {
	return (
		APPROVAL_ACTION_LABEL[action as ApprovalAction]?.() ?? DRAFT_ACTION_LABEL[action]?.() ?? action
	);
}

/** The setting that a `data_api.update` request asks for (contract draft); null for any other. */
export const askedDataApi = (approval: Pick<Approval, 'resource'>): DataApiSetting | null =>
	(approval.resource as { data_api?: DataApiSetting | null }).data_api ?? null;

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
