import type { Role } from '#lib/api/types.js';
import { m } from '#lib/paraglide/messages.js';

export const ROLE_LABEL: Record<Role, () => string> = {
	owner: m.role_owner,
	admin: m.role_admin,
	developer: m.role_developer,
	viewer: m.role_viewer
};

export function roleLabel(role: Role): string {
	return ROLE_LABEL[role]();
}

/** Roles the caller may hand out: only owners can create other owners. */
export function assignableRoles(callerRole: Role | undefined): Role[] {
	return callerRole === 'owner'
		? ['owner', 'admin', 'developer', 'viewer']
		: ['admin', 'developer', 'viewer'];
}
