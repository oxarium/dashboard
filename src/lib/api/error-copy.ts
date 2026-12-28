import { m } from '#lib/paraglide/messages.js';
import { addErrorCopy, addWaitCopy, type CORE_CODES } from './errors';
import { waitText } from './wait';

// The sentences for the codes any screen can meet, and for field-level codes. Loaded by
// `loadErrorCopy()` when the first request fails, so pages that work do not carry them.
const copy: Record<(typeof CORE_CODES)[number], () => string> = {
	bad_request: m.error_bad_request,
	validation_failed: m.error_validation_failed,
	unauthenticated: m.error_unauthenticated,
	invalid_credentials: m.error_invalid_credentials,
	mfa_invalid: m.error_mfa_invalid,
	session_expired: m.error_session_expired,
	csrf_rejected: m.error_csrf_rejected,
	forbidden: m.error_forbidden,
	not_found: m.error_not_found,
	overloaded: m.error_overloaded,
	plan_required: m.error_plan_required,
	conflict: m.error_conflict,
	name_taken: m.error_name_taken,
	email_taken: m.error_email_taken,
	sign_in_required: m.error_sign_in_required,
	last_owner: m.error_last_owner,
	confirmation_mismatch: m.error_confirmation_mismatch,
	production_protected: m.error_production_protected,
	approval_not_pending: m.error_approval_not_pending,
	mfa_setup_required: m.error_mfa_setup_required,
	payment_required: m.error_payment_required,
	data_api_not_ready: m.error_data_api_not_ready,
	recent_sign_in_required: m.error_recent_sign_in_required,
	variable_managed: m.error_variable_managed,
	database_busy: m.error_database_busy,
	rotation_in_progress: m.error_rotation_in_progress,
	database_not_ready: m.error_database_not_ready,
	approval_invalid: m.error_approval_invalid,
	rate_limited: m.error_rate_limited,
	payload_too_large: m.error_payload_too_large,
	request_timeout: m.error_request_timeout,
	disk_full: m.error_disk_full,
	internal: m.error_internal,
	account_disabled: m.error_account_disabled,
	account_is_operator: m.error_account_is_operator,
	project_suspended: m.error_project_suspended,
	plan_limit: m.error_plan_limit,
	free_active_limit: m.error_free_active_limit,
	credit_exhausted: m.error_credit_exhausted,
	mail_quota_exceeded: m.error_mail_quota_exceeded,
	workspace_pending_deletion: m.error_workspace_pending_deletion,
	capacity: m.error_capacity,
	set_in_environment: m.error_set_in_environment,
	not_in_preview: m.error_not_in_preview
};

addErrorCopy(copy, {
	required: () => m.field_required(),
	too_short: (field) =>
		field.includes('password') ? m.field_password_too_short() : m.field_too_short(),
	too_long: () => m.field_too_long(),
	invalid_format: (field) =>
		field.includes('email')
			? m.field_email_invalid()
			: field.startsWith('writers')
				? m.field_writers_invalid()
				: m.field_invalid_format(),
	taken: () => m.field_taken(),
	invalid_value: () => m.field_invalid_value(),
	too_many: (field) =>
		field === 'writers'
			? m.field_writers_too_many()
			: field === 'port'
				? m.field_port_too_many()
				: m.field_too_many(),
	// A shared attribute's writers (auth.md, user attributes).
	unknown_project: (field) =>
		field === 'writers' ? m.field_writers_unknown() : m.field_invalid_format(),
	duplicate: (field) =>
		field === 'writers' ? m.field_writers_duplicate() : m.field_invalid_format(),
	invalid_type: (field) =>
		field.startsWith('writers') ? m.field_writers_invalid() : m.field_invalid_format(),
	not_allowed: (field) =>
		field === 'writers' ? m.field_writers_not_allowed() : m.field_invalid_format(),
	out_of_range: () => m.field_out_of_range(),
	not_found: () => m.field_not_found(),
	private_address: () => m.field_private_address(),
	https_required: () => m.field_https_required(),
	tier_limit: () => m.compute_scale_tier_limit()
});

addWaitCopy({ rateLimited: (seconds) => m.error_rate_limited_wait({ wait: waitText(seconds) }) });
