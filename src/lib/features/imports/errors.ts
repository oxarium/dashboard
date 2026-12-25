import { addErrorCopy } from '#lib/api/errors.js';
import { m } from '#lib/paraglide/messages.js';

// Sentences for the problem codes only imports answer. `auth_disabled` on a cutover is worded
// for imports where it is caught (CutoverPanel); the workspace-wide sentence stays as it is.
addErrorCopy(
	{
		import_in_progress: m.error_import_in_progress,
		import_not_ready: m.error_import_not_ready,
		data_api_changed: m.error_data_api_changed,
		preview_limit: m.error_preview_limit
	},
	{
		blocked_address: () => m.import_field_blocked_address(),
		tls_required: () => m.import_field_tls_required(),
		unresolvable: () => m.import_field_unresolvable()
	}
);
