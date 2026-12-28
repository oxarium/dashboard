import { addErrorCopy } from '#lib/api/errors.js';
import { m } from '#lib/paraglide/messages.js';

// Sentences for the problem codes that only sandboxes answer (contract sandboxes.md).
addErrorCopy({
	no_room: m.error_no_room,
	no_address: m.error_no_address,
	sandbox_ended: m.error_sandbox_ended,
	sandbox_starting: m.error_sandbox_starting
});
