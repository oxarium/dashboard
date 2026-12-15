import { to } from '#lib/routes.js';
import { redirect } from '@sveltejs/kit';

// The admin console opens on its first section.
export function load() {
	redirect(307, to.adminWorkspaces());
}
