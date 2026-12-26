import { addErrorCopy } from '#lib/api/errors.js';
import { m } from '#lib/paraglide/messages.js';

// Sentences for the problem codes only compute endpoints answer. Imported by the compute API
// modules, so they load with those screens instead of with every page.
addErrorCopy({
	not_supported: m.error_not_supported,
	compute_not_ready: m.error_compute_not_ready,
	builds_unavailable: m.error_builds_unavailable,
	deployment_in_progress: m.error_deployment_in_progress,
	deployment_not_promotable: m.error_deployment_not_promotable,
	no_rollback_target: m.error_no_rollback_target,
	domain_taken: m.error_domain_taken,
	preview_limit: m.error_preview_limit,
	migration_changed: m.error_migration_changed,
	migration_lock_timeout: m.error_migration_lock_timeout,
	github_not_configured: m.error_github_not_configured,
	repository_not_linked: m.error_repository_not_linked,
	github_state_invalid: m.error_github_state_invalid,
	source_too_large: m.error_source_too_large,
	tier_limit_exceeded: m.error_tier_limit_exceeded,
	service_not_running: m.error_service_not_running,
	too_many_commands: m.error_too_many_commands,
	agent_outdated: m.error_agent_outdated
});
// A self-hosted server without room for more memory or one instance more (422 does_not_fit);
// the server's detail, which says how much, is shown in its place when it has one.
addErrorCopy({}, { does_not_fit: () => m.field_does_not_fit() });
