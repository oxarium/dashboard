import type { CannotBuild } from '#lib/api/types.js';
import { m } from '#lib/paraglide/messages.js';

/** Why this server builds no repository (`Meta.cannot_build`), for whoever looks for that. */
export const CANNOT_BUILD: Record<CannotBuild, () => string> = {
	too_small: m.git_cannot_too_small,
	agent_too_old: m.git_cannot_agent_too_old,
	no_sandbox: m.git_cannot_no_sandbox,
	switched_off: m.git_cannot_switched_off,
	no_server: m.git_cannot_no_server,
	not_set_up: m.git_cannot_not_set_up
};
