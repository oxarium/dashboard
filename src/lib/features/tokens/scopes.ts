import type { Role, TokenScope } from '#lib/api/types.js';
import { hasRole } from '#lib/api/types.js';
import { m } from '#lib/paraglide/messages.js';

export const SCOPE_LABEL: Record<TokenScope, () => string> = {
	'projects:read': m.scope_projects_read,
	'projects:write': m.scope_projects_write,
	'variables:read': m.scope_variables_read,
	'variables:write': m.scope_variables_write,
	'approvals:read': m.scope_approvals_read,
	'audit:read': m.scope_audit_read,
	'members:read': m.scope_members_read,
	'databases:read': m.scope_databases_read,
	'databases:write': m.scope_databases_write,
	'deployments:read': m.scope_deployments_read,
	'deployments:write': m.scope_deployments_write,
	'logs:read': m.scope_logs_read
};

export const DEFAULT_SCOPES: TokenScope[] = ['projects:read', 'variables:read'];

/**
 * Lowest workspace role whose permissions cover a scope (contract README, "Roles"). A token can
 * only carry scopes its creator's role allows.
 */
const SCOPE_ROLE: Record<TokenScope, Role> = {
	'projects:read': 'viewer',
	'variables:read': 'viewer',
	'members:read': 'viewer',
	'deployments:read': 'viewer',
	'databases:read': 'developer',
	'projects:write': 'developer',
	'variables:write': 'developer',
	'databases:write': 'developer',
	'deployments:write': 'developer',
	'logs:read': 'developer',
	'approvals:read': 'admin',
	'audit:read': 'admin'
};

export function scopeAllowed(role: Role | undefined, scope: TokenScope): boolean {
	return hasRole(role, SCOPE_ROLE[scope]);
}

/** Why a scope is not offered to this role, or null when it is. */
export function scopeBlocker(role: Role | undefined, scope: TokenScope): string | null {
	if (scopeAllowed(role, scope)) return null;
	return SCOPE_ROLE[scope] === 'admin' ? m.role_needs_admin() : m.role_needs_developer();
}

/** Every token expires (contract #41): 1–365 days, 30 by default. There is no "never". */
export const EXPIRY_OPTIONS = [7, 30, 90, 365] as const;
export const DEFAULT_EXPIRY = 30;
export type Expiry = (typeof EXPIRY_OPTIONS)[number];
