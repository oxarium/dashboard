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
	'approval.expired': m.audit_approval_expired,
	'workspace.deleted': m.audit_workspace_deleted,
	'workspace.deletion_requested': m.audit_workspace_deletion_requested,
	'workspace.restored': m.audit_workspace_restored,
	'workspace.purged': m.audit_workspace_purged,
	'workspace.export_requested': m.audit_workspace_export_requested,
	'workspace.export_ready': m.audit_workspace_export_ready,
	'member.invitation_revoked': m.audit_member_invitation_revoked,
	'token.used_first': m.audit_token_used_first,
	'account.login': m.audit_account_login,
	'account.login_failed': m.audit_account_login_failed,
	'account.mfa_enabled': m.audit_account_mfa_enabled,
	'account.mfa_disabled': m.audit_account_mfa_disabled,
	'account.password_changed': m.audit_account_password_changed,
	'account.session_revoked': m.audit_account_session_revoked,
	// Instance level (fleet, operators): /v1/admin/audit
	'node.joined': m.audit_node_joined,
	'node.cordoned': m.audit_node_cordoned,
	'node.uncordoned': m.audit_node_uncordoned,
	'node.ready': m.audit_node_ready,
	'node.health_changed': m.audit_node_health_changed,
	'node.draining': m.audit_node_draining,
	'node.removed': m.audit_node_removed,
	'join_token.created': m.audit_join_token_created,
	'join_token.revoked': m.audit_join_token_revoked,
	'workload.created': m.audit_workload_created,
	'workload.updated': m.audit_workload_updated,
	'workload.deleted': m.audit_workload_deleted,
	'instance.restart_requested': m.audit_instance_restart_requested,
	'operator.granted': m.audit_operator_granted,
	'operator.revoked': m.audit_operator_revoked,
	// Databases (iteration 3)
	'database.created': m.audit_database_created,
	'database.ready': m.audit_database_ready,
	'database.maintenance_scheduled': m.audit_database_maintenance_scheduled,
	'database.maintenance_urgent': m.audit_database_maintenance_urgent,
	'database.maintenance_canceled': m.audit_database_maintenance_canceled,
	'database.maintenance_imminent': m.audit_database_maintenance_imminent,
	'database.maintenance_done': m.audit_database_maintenance_done,
	'database.deleted': m.audit_database_deleted,
	'database.settings_updated': m.audit_database_settings_updated,
	'database.backup_requested': m.audit_database_backup_requested,
	'database.restore_requested': m.audit_database_restore_requested,
	'database.restored': m.audit_database_restored,
	'database.credentials_rotated': m.audit_database_credentials_rotated,
	'database.credentials_revealed': m.audit_database_credentials_revealed,
	'database.extension_added': m.audit_database_extension_added,
	'database.extension_removed': m.audit_database_extension_removed,
	'database.query': m.audit_database_query,
	'database.session_created': m.audit_database_session_created,
	'database.session_revoked': m.audit_database_session_revoked,
	'database.tunnel_opened': m.audit_database_tunnel_opened,
	'database.tunnel_closed': m.audit_database_tunnel_closed,
	'database.moved': m.audit_database_moved,
	'database.tier_changed': m.audit_database_tier_changed,
	'database.failed': m.audit_database_failed,
	'workspace_database.created': m.audit_workspace_database_created,
	'workspace_database.access_updated': m.audit_workspace_database_access_updated,
	// Compute and deploys (iteration 4)
	'database.migrations_applied': m.audit_database_migrations_applied,
	'service.created': m.audit_service_created,
	'service.updated': m.audit_service_updated,
	'service.deleted': m.audit_service_deleted,
	'service.runtime_updated': m.audit_service_runtime_updated,
	'service.removed': m.audit_service_removed,
	'service.restarted': m.audit_service_restarted,
	'service.run_requested': m.audit_service_run_requested,
	'service.exec': m.audit_service_exec,
	'service.exec_ended': m.audit_service_exec_ended,
	'service.terminal_opened': m.audit_service_terminal_opened,
	'service.terminal_closed': m.audit_service_terminal_closed,
	'deployment.created': m.audit_deployment_created,
	'deployment.ready': m.audit_deployment_ready,
	'deployment.failed': m.audit_deployment_failed,
	'deployment.canceled': m.audit_deployment_canceled,
	'deployment.promoted': m.audit_deployment_promoted,
	'deployment.rolled_back': m.audit_deployment_rolled_back,
	'deployment.migrations_applied': m.audit_deployment_migrations_applied,
	'domain.added': m.audit_domain_added,
	'domain.verified': m.audit_domain_verified,
	'domain.removed': m.audit_domain_removed,
	'repository.linked': m.audit_repository_linked,
	'repository.unlinked': m.audit_repository_unlinked,
	'repository.webhook_secret_made': m.audit_repository_webhook_secret_made,
	'repository.host_key_forgotten': m.audit_repository_host_key_forgotten,
	'github_installation.linked': m.audit_github_installation_linked,
	'github_installation.unlinked': m.audit_github_installation_unlinked,
	'github_app.registered': m.audit_github_app_registered,
	'github_app.removed': m.audit_github_app_removed,
	'registry_credential.set': m.audit_registry_credential_set,
	'registry_credential.deleted': m.audit_registry_credential_deleted,
	'deploy_settings.updated': m.audit_deploy_settings_updated,
	'log.tail_opened': m.audit_log_tail_opened,
	'environment.auto_created': m.audit_environment_auto_created,
	'environment.auto_deleted': m.audit_environment_auto_deleted,
	// The names the server writes for GitHub and certificates (the ones above are older drafts).
	'github.app_registered': m.audit_github_app_registered,
	'github.app_removed': m.audit_github_app_removed,
	'github.installation_linked': m.audit_github_installation_linked,
	'github.installation_unlinked': m.audit_github_installation_unlinked,
	'domain.certificate_issued': m.audit_domain_certificate_issued,
	'certificate.stored': m.audit_certificate_stored,
	'database.purged': m.audit_database_purged,
	// Postgres OOM kills, reported by the node agent (PlanetScale action #31)
	'database.oom_killed': m.audit_database_oom_killed,
	// End-user sign-in and webhooks (iteration 5)
	'auth.settings_updated': m.audit_auth_settings_updated,
	'auth.secret_key_rotated': m.audit_auth_secret_key_rotated,
	'auth.signing_key_rotated': m.audit_auth_signing_key_rotated,
	'webhook.created': m.audit_webhook_created,
	'webhook.updated': m.audit_webhook_updated,
	'webhook.deleted': m.audit_webhook_deleted,
	'webhook.disabled': m.audit_webhook_disabled,
	'webhook.redelivered': m.audit_webhook_redelivered,
	'webhook.signing_key_rotated': m.audit_webhook_signing_key_rotated,
	// Billing and Ledger (iteration 6)
	'billing.connection_created': m.audit_billing_connection_created,
	'billing.connection_updated': m.audit_billing_connection_updated,
	'billing.connection_deleted': m.audit_billing_connection_deleted,
	'billing.product_created': m.audit_billing_product_created,
	'billing.product_updated': m.audit_billing_product_updated,
	'billing.product_repriced': m.audit_billing_product_repriced,
	'billing.product_archived': m.audit_billing_product_archived,
	'billing.product_deleted': m.audit_billing_product_deleted,
	'billing.payment_approved': m.audit_billing_payment_approved,
	'billing.payment_rejected': m.audit_billing_payment_rejected,
	'billing.payment_marked_refunded': m.audit_billing_payment_marked_refunded,
	'billing.proof_viewed': m.audit_billing_proof_viewed,
	'billing.subscription_canceled': m.audit_billing_subscription_canceled,
	'billing.entitlement_granted': m.audit_billing_entitlement_granted,
	'billing.entitlement_revoked': m.audit_billing_entitlement_revoked,
	'billing.settings_updated': m.audit_billing_settings_updated,
	'ledger.created': m.audit_ledger_created,
	'ledger.updated': m.audit_ledger_updated,
	'ledger.deleted': m.audit_ledger_deleted,
	'ledger.adjusted': m.audit_ledger_adjusted,
	'ledger.integrity_failed': m.audit_ledger_integrity_failed,
	// Analytics (iteration 7)
	'analytics.settings_updated': m.audit_analytics_settings_updated,
	'analytics.erased': m.audit_analytics_erased,
	'account.confirmed': m.audit_account_confirmed,
	'account.confirm_failed': m.audit_account_confirm_failed,
	'account.created': m.audit_account_created,
	'account.deleted': m.audit_account_deleted,
	'account.identity_linked': m.audit_account_identity_linked,
	'admin.account.disabled': m.audit_admin_account_disabled,
	'admin.account.enabled': m.audit_admin_account_enabled,
	'admin.account.signed_out': m.audit_admin_account_signed_out,
	'admin.platform_payment.approved': m.audit_admin_platform_payment_approved,
	'admin.platform_payment.rejected': m.audit_admin_platform_payment_rejected,
	'admin.project.suspended': m.audit_admin_project_suspended,
	'admin.project.resumed': m.audit_admin_project_resumed,
	'admin.viewed': m.audit_admin_viewed,
	'alert.acknowledged': m.audit_alert_acknowledged,
	'alert_channel.created': m.audit_alert_channel_created,
	'alert_channel.updated': m.audit_alert_channel_updated,
	'alert_channel.secret_rotated': m.audit_alert_channel_secret_rotated,
	'addon.added': m.audit_addon_added,
	'addon.changed': m.audit_addon_changed,
	'addon.credentials_revealed': m.audit_addon_credentials_revealed,
	'addon.recovered': m.audit_addon_recovered,
	'addon.removed': m.audit_addon_removed,
	'addon.updated': m.audit_addon_updated,
	'alert_channel.deleted': m.audit_alert_channel_deleted,
	'alert_rules.updated': m.audit_alert_rules_updated,
	'analytics.annotation_created': m.audit_analytics_annotation_created,
	'analytics.annotation_deleted': m.audit_analytics_annotation_deleted,
	'analytics.delivery_updated': m.audit_analytics_delivery_updated,
	'analytics.environment_moved': m.audit_analytics_environment_moved,
	'analytics.export_requested': m.audit_analytics_export_requested,
	'analytics.export_ready': m.audit_analytics_export_ready,
	'analytics.shard_registered': m.audit_analytics_shard_registered,
	'analytics.shard_updated': m.audit_analytics_shard_updated,
	'analytics.shard_removed': m.audit_analytics_shard_removed,
	'analytics.shard_rebuilt': m.audit_analytics_shard_rebuilt,
	'analytics.shard_repinned': m.audit_analytics_shard_repinned,
	'analytics.sql_run': m.audit_analytics_sql_run,
	'app.backup_damaged': m.audit_app_backup_damaged,
	'app.backup_failed': m.audit_app_backup_failed,
	'app.backup_requested': m.audit_app_backup_requested,
	'app.backup_set_created': m.audit_app_backup_set_created,
	'app.backup_settings_changed': m.audit_app_backup_settings_changed,
	'app.restore_failed': m.audit_app_restore_failed,
	'app.restore_started': m.audit_app_restore_started,
	'app.restore_undone': m.audit_app_restore_undone,
	'app.restored': m.audit_app_restored,
	'app.volume_deleted': m.audit_app_volume_deleted,
	'disk.deleted': m.audit_disk_deleted,
	'attribute.created': m.audit_attribute_created,
	'attribute.updated': m.audit_attribute_updated,
	'attribute.deleted': m.audit_attribute_deleted,
	'auth.key_in_browser': m.audit_auth_key_in_browser,
	'data_api.key_in_browser': m.audit_auth_key_in_browser,
	'auth.limit_tripped': m.audit_auth_limit_tripped,
	'auth.mail_quota_reached': m.audit_auth_mail_quota_reached,
	'auth.link_generated': m.audit_auth_link_generated,
	'auth.factor_deleted': m.audit_auth_factor_deleted,
	'auth.user_created': m.audit_auth_user_created,
	'auth.user_updated': m.audit_auth_user_updated,
	'auth.user_deleted': m.audit_auth_user_deleted,
	'user.deleted': m.audit_auth_user_deleted,
	'auth.user_invited': m.audit_auth_user_invited,
	'auth.users_read': m.audit_auth_users_read,
	'user.attributes_updated': m.audit_user_attributes_updated,
	'user.banned': m.audit_user_banned,
	'user.unbanned': m.audit_user_unbanned,
	'user.exported': m.audit_user_exported,
	'user.not_me': m.audit_user_not_me,
	'user.password_link_sent': m.audit_user_password_link_sent,
	'user.password_ended': m.audit_user_password_ended,
	'user.second_step_reset': m.audit_user_second_step_reset,
	'user.sessions_revoked': m.audit_user_sessions_revoked,
	'data_api.enabled': m.audit_data_api_enabled,
	'data_api.disabled': m.audit_data_api_disabled,
	'data_api.updated': m.audit_data_api_updated,
	'database.access_updated': m.audit_workspace_database_access_updated,
	'database.updated': m.audit_database_settings_updated,
	'database.admin_updated': m.audit_database_admin_updated,
	'database.archive_requested': m.audit_database_archive_requested,
	'database.archived': m.audit_database_archived,
	'database.archive_failed': m.audit_database_archive_failed,
	'database.unarchived': m.audit_database_unarchived,
	'database.unarchive_failed': m.audit_database_unarchive_failed,
	'database.reap_warning': m.audit_database_reap_warning,
	'database.reap_canceled': m.audit_database_reap_canceled,
	'database.backup_download_requested': m.audit_database_backup_download_requested,
	'database.backup_retention_failing': m.audit_database_backup_retention_failing,
	'database.backup_storage_high': m.audit_database_backup_storage_high,
	'database.backup_verification_requested': m.audit_database_backup_verification_requested,
	'database.backup_verified': m.audit_database_backup_verified,
	'database.backup_verification_failed': m.audit_database_backup_verification_failed,
	'database.crash_loop': m.audit_database_crash_loop,
	'database.disk_full': m.audit_database_disk_full,
	'database.disk_high': m.audit_database_disk_high,
	'database.extension_drop_failed': m.audit_database_extension_drop_failed,
	'database.move_started': m.audit_database_move_started,
	'database.move_failed': m.audit_database_move_failed,
	'database.operation_ended': m.audit_database_operation_ended,
	'database.plan_applied': m.audit_database_plan_applied,
	'database.restore_started': m.audit_database_restore_started,
	'database.restore_failed': m.audit_database_restore_failed,
	'instance.settings_changed': m.audit_instance_settings_changed,
	'instance.settings_removed': m.audit_instance_settings_removed,
	'migration.import_started': m.audit_migration_import_started,
	'migration.preview_ready': m.audit_migration_preview_ready,
	'migration.import_failed': m.audit_migration_import_failed,
	'migration.canceled': m.audit_migration_canceled,
	'migration.expired': m.audit_migration_expired,
	'migration.cutover_requested': m.audit_migration_cutover_requested,
	'migration.cutover_started': m.audit_migration_cutover_started,
	'migration.cutover_completed': m.audit_migration_cutover_completed,
	'migration.cutover_failed': m.audit_migration_cutover_failed,
	'migration.source_erased': m.audit_migration_source_erased,
	'node.requested': m.audit_node_requested,
	'node.request_failed': m.audit_node_request_failed,
	'node.released': m.audit_node_released,
	'node.disk_high': m.audit_node_disk_high,
	'node.disk_ok': m.audit_node_disk_ok,
	'platform.backup_late': m.audit_platform_backup_late,
	'platform.backup_ok': m.audit_platform_backup_ok,
	'platform.recovered': m.audit_platform_recovered,
	'platform.recovery_key_confirmed': m.audit_platform_recovery_key_confirmed,
	'platform.superseded': m.audit_platform_superseded,
	'platform.names_changed': m.audit_platform_names_changed,
	'platform.upgrade_requested': m.audit_platform_upgrade_requested,
	'platform.plan_updated': m.audit_platform_plan_updated,
	'platform.invoice_issued': m.audit_platform_invoice_issued,
	'platform.invoice_voided': m.audit_platform_invoice_voided,
	'service.paused': m.audit_service_paused,
	'service.resumed': m.audit_service_resumed,
	'service.pause_warning': m.audit_service_pause_warning,
	'service.pause_canceled': m.audit_service_pause_canceled,
	'service.plan_applied': m.audit_service_plan_applied,
	'status.incident_opened': m.audit_status_incident_opened,
	'status.incident_updated': m.audit_status_incident_updated,
	'workspace.credit_added': m.audit_workspace_credit_added,
	'workspace.currency_changed': m.audit_workspace_currency_changed,
	'workspace.invoice_details_updated': m.audit_workspace_invoice_details_updated,
	'workspace.paid': m.audit_workspace_paid,
	'workspace.payment_due': m.audit_workspace_payment_due,
	'workspace.grace': m.audit_workspace_grace,
	'workspace.expired_unpaid': m.audit_workspace_expired_unpaid,
	'workspace.plan_changed': m.audit_workspace_plan_changed,
	'workspace.plan_change_scheduled': m.audit_workspace_plan_change_scheduled,
	'workspace.plan_limits_applied': m.audit_workspace_plan_limits_applied,
	'workspace.suspended': m.audit_workspace_suspended,
	'workspace.resumed': m.audit_workspace_resumed
};

/** Every action this dashboard has words for (copy parity tests). */
export const LABELLED_ACTIONS = Object.keys(LABELS);

/** Human label for known actions; unknown actions show their code as-is. */
export function actionLabel(action: string): string {
	return LABELS[action]?.() ?? action;
}

export const ACTION_FILTERS = [
	{ value: 'project.', label: m.nav_projects },
	{ value: 'environment.', label: m.nav_environments },
	{ value: 'variable.', label: m.nav_variables },
	{ value: 'deployment.', label: m.compute_tab_deployments },
	{ value: 'service.', label: m.compute_tab_services },
	{ value: 'domain.', label: m.compute_tab_domains },
	{ value: 'database.', label: m.nav_databases },
	{ value: 'workspace_database.', label: m.wsdb_title },
	{ value: 'data_api.', label: m.data_api },
	{ value: 'auth.', label: m.nav_auth },
	{ value: 'user.', label: m.nav_people },
	{ value: 'billing.', label: m.nav_billing },
	{ value: 'ledger.', label: m.nav_ledgers },
	{ value: 'webhook.', label: m.webhook_tab },
	{ value: 'analytics.', label: m.nav_analytics },
	{ value: 'migration.', label: m.nav_imports },
	// `alert.`, `alert_channel.` and `alert_rules.`
	{ value: 'alert', label: m.nav_alerts },
	{ value: 'approval.', label: m.nav_approvals },
	{ value: 'member.', label: m.nav_members },
	{ value: 'token.', label: m.nav_tokens },
	{ value: 'workspace.', label: m.audit_filter_workspace },
	{ value: 'account.', label: m.nav_account }
] as const;

export const FLEET_ACTION_FILTERS = [
	{ value: 'node.', label: m.nav_nodes },
	{ value: 'join_token.', label: m.audit_filter_join_tokens },
	{ value: 'workload.', label: m.nav_workloads },
	{ value: 'instance.', label: m.audit_filter_instances },
	{ value: 'database.', label: m.nav_databases },
	{ value: 'operator.', label: m.nav_operators },
	{ value: 'platform.', label: m.nav_installation }
] as const;

const text = (value: unknown): string | null =>
	typeof value === 'string' || typeof value === 'number' ? String(value) : null;

/**
 * Short, non-secret details from `metadata` worth showing next to the action. A self-hosted
 * server has no plans (`cloud` false), so the tier it keeps inside is not one of them.
 */
export function auditDetail(event: Pick<AuditEvent, 'metadata'>, cloud = true): string {
	const meta = event.metadata;
	const parts: string[] = [];
	const environment = text(meta.environment);
	if (environment) parts.push(environment);
	const pool = text(meta.pool);
	if (pool) parts.push(pool);
	const ref = text(meta.ref) ?? text(meta.database_ref);
	if (ref) parts.push(ref);
	for (const key of ['role', 'extension', ...(cloud ? ['tier'] : []), 'node']) {
		const value = text(meta[key]);
		if (value) parts.push(value);
	}
	// `database.oom_killed`: how many kills this report saw (never query text, only ids).
	const kills = text(meta.kills);
	if (kills !== null && meta.activity !== undefined) parts.push(m.audit_oom_detail({ kills }));
	const from = text(meta.from);
	const to = text(meta.to);
	if (from !== null && to !== null) parts.push(`${from} → ${to}`);
	return parts.join(', ');
}

/**
 * Who the caller says it is, and what it says it was asked (`X-Agent-Name`, `X-Agent-Prompt`).
 * The server stores both as sent and checks neither: show them with "self-reported".
 */
export function auditAgent(
	event: Pick<AuditEvent, 'metadata'>
): { name: string | null; prompt: string | null } | null {
	const said = (value: unknown) =>
		typeof value === 'string' && value.trim() ? value.trim() : null;
	const name = said(event.metadata.agent);
	const prompt = said(event.metadata.prompt);
	return name || prompt ? { name, prompt } : null;
}

/** The X-Change-Reason the actor gave (an agent's stated intent), if any. */
export function auditReason(event: Pick<AuditEvent, 'metadata'>): string | null {
	const reason = event.metadata.reason;
	return typeof reason === 'string' && reason.trim() ? reason.trim() : null;
}
