import type { AuditEvent } from '#lib/api/types.js';
import { m } from '#lib/paraglide/messages.js';

const LABELS: Record<string, () => string> = {
	'workspace.created': m.audit_workspace_created,
	'workspace.renamed': m.audit_workspace_renamed,
	'project.created': m.audit_project_created,
	'project.renamed': m.audit_project_renamed,
	'project.deleted': m.audit_project_deleted,
	'environment.created': m.audit_environment_created,
	'environment.deleted': m.audit_environment_deleted,
	'variable.set': m.audit_variable_set,
	'variable.deleted': m.audit_variable_deleted,
	'member.invited': m.audit_member_invited,
	'member.joined': m.audit_member_joined,
	'member.role_changed': m.audit_member_role_changed,
	'member.removed': m.audit_member_removed,
	'token.created': m.audit_token_created,
	'token.revoked': m.audit_token_revoked,
	'approval.requested': m.audit_approval_requested,
	'approval.approved': m.audit_approval_approved,
	'approval.rejected': m.audit_approval_rejected,
	'workspace.deleted': m.audit_workspace_deleted,
	'member.invitation_revoked': m.audit_member_invitation_revoked,
	'token.used_first': m.audit_token_used_first,
	'account.login': m.audit_account_login,
	'account.login_failed': m.audit_account_login_failed,
	'account.mfa_enabled': m.audit_account_mfa_enabled,
	'account.mfa_disabled': m.audit_account_mfa_disabled,
	'account.password_changed': m.audit_account_password_changed,
	// Instance level (fleet, operators): /v1/admin/audit
	'node.joined': m.audit_node_joined,
	'node.cordoned': m.audit_node_cordoned,
	'node.uncordoned': m.audit_node_uncordoned,
	'node.draining': m.audit_node_draining,
	'node.removed': m.audit_node_removed,
	'join_token.created': m.audit_join_token_created,
	'join_token.revoked': m.audit_join_token_revoked,
	'workload.created': m.audit_workload_created,
	'workload.updated': m.audit_workload_updated,
	'workload.deleted': m.audit_workload_deleted,
	'instance.restart_requested': m.audit_instance_restart_requested,
	'operator.granted': m.audit_operator_granted,
	'operator.revoked': m.audit_operator_revoked
};

/** Human label for known actions; unknown actions show their code as-is. */
export function actionLabel(action: string): string {
	return LABELS[action]?.() ?? action;
}

export const ACTION_FILTERS = [
	{ value: 'project.', label: m.nav_projects },
	{ value: 'environment.', label: m.nav_environments },
	{ value: 'variable.', label: m.nav_variables },
	{ value: 'member.', label: m.nav_members },
	{ value: 'token.', label: m.nav_tokens },
	{ value: 'approval.', label: m.nav_approvals },
	{ value: 'workspace.', label: m.audit_filter_workspace },
	{ value: 'account.', label: m.nav_account }
] as const;

export const FLEET_ACTION_FILTERS = [
	{ value: 'node.', label: m.nav_nodes },
	{ value: 'join_token.', label: m.audit_filter_join_tokens },
	{ value: 'workload.', label: m.nav_workloads },
	{ value: 'instance.', label: m.audit_filter_instances },
	{ value: 'operator.', label: m.nav_operators }
] as const;

const text = (value: unknown): string | null =>
	typeof value === 'string' || typeof value === 'number' ? String(value) : null;

/** Short, non-secret details from `metadata` worth showing next to the action. */
export function auditDetail(event: Pick<AuditEvent, 'metadata'>): string {
	const meta = event.metadata;
	const parts: string[] = [];
	const environment = text(meta.environment);
	if (environment) parts.push(environment);
	const pool = text(meta.pool);
	if (pool) parts.push(pool);
	const from = text(meta.from);
	const to = text(meta.to);
	if (from !== null && to !== null) parts.push(`${from} → ${to}`);
	return parts.join(' · ');
}

/** The X-Change-Reason the actor gave (an agent's stated intent), if any. */
export function auditReason(event: Pick<AuditEvent, 'metadata'>): string | null {
	const reason = event.metadata.reason;
	return typeof reason === 'string' && reason.trim() ? reason.trim() : null;
}
