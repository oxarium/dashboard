// What only first-time setup can answer with; imported by the setup page for its side effect.
import { addErrorCopy } from '#lib/api/errors.js';
import { m } from '#lib/paraglide/messages.js';

addErrorCopy({
	already_set_up: m.error_already_set_up,
	setup_token_invalid: m.error_setup_token_invalid
});
