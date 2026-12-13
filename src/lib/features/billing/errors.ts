import { addErrorCopy } from '#lib/api/errors.js';
import { m } from '#lib/paraglide/messages.js';

// Sentences for the problem codes only Billing and Ledger answer (both live in the Workspace DB).
// Imported by their API modules, so they load with those screens.
addErrorCopy({
	database_unavailable: m.error_database_unavailable,
	auth_disabled: m.error_auth_disabled,
	auth_not_ready: m.error_auth_not_ready,
	billing_not_ready: m.error_billing_not_ready,
	ledger_not_enabled: m.error_ledger_not_enabled,
	no_payment_connection: m.error_no_payment_connection,
	connection_check_failed: m.error_connection_check_failed,
	user_required: m.error_user_required,
	insufficient_balance: m.error_insufficient_balance,
	idempotency_key_reused: m.error_idempotency_key_reused
});
