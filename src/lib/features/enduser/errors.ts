import { addErrorCopy } from '#lib/api/errors.js';
import { m } from '#lib/paraglide/messages.js';

// Sentences for the problem codes only end-user sign-in and its webhooks answer. Imported by
// their API modules, so they load with those screens.
addErrorCopy({
	database_unavailable: m.error_database_unavailable,
	auth_disabled: m.error_auth_disabled,
	auth_not_ready: m.error_auth_not_ready,
	issuer_in_use: m.error_issuer_in_use,
	session_attributes_too_large: m.error_session_attributes_too_large,
	webhook_limit_reached: m.error_webhook_limit_reached
});
