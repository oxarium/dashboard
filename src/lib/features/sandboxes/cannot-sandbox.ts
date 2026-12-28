import type { CannotSandbox } from '#lib/api/types.js';
import { m } from '#lib/paraglide/messages.js';

/** Why this server has no sandboxes (`Meta.cannot_sandbox`), for whoever runs it. */
export const CANNOT_SANDBOX: Record<Exclude<CannotSandbox, 'switched_off'>, () => string> = {
	agent_too_old: m.sandbox_cannot_agent_too_old,
	too_small: m.sandbox_cannot_too_small,
	no_sandbox: m.sandbox_cannot_no_sandbox,
	no_connection_limit: m.sandbox_cannot_no_connection_limit,
	no_server: m.sandbox_cannot_no_server,
	not_set_up: m.sandbox_cannot_not_set_up
};
