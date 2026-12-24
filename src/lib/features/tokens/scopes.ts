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
	'logs:read': m.scope_logs_read,
	'auth:read': m.scope_auth_read,
	'auth:write': m.scope_auth_write,
	'billing:read': m.scope_billing_read,
	'billing:write': m.scope_billing_write,
	'metrics:read': m.scope_metrics_read
};

export const DEFAULT_SCOPES: TokenScope[] = ['projects:read', 'variables:read'];

/** What `oxa link`, `oxa deploy` and `oxa logs` need, on a computer or in CI. */
export const DEPLOY_SCOPES: TokenScope[] = [
	'projects:read',
	'deployments:read',
	'deployments:write',
	'logs:read'
];

/** What most tokens are made for: a whole set at once, above the single permissions. */
export const SCOPE_SETS = [
	{ id: 'deploy', label: m.tokens_for_deploy, scopes: DEPLOY_SCOPES },
	{ id: 'read', label: m.tokens_for_read, scopes: DEFAULT_SCOPES }
] as const;

/** The set that `scopes` is exactly, or null for a choice of one's own. */
export function scopeSet(scopes: readonly TokenScope[]): (typeof SCOPE_SETS)[number]['id'] | null {
	const same = (set: readonly TokenScope[]) =>
		set.length === scopes.length && set.every((scope) => scopes.includes(scope));
	return SCOPE_SETS.find((set) => same(set.scopes))?.id ?? null;
}

/**
 * Lowest workspace role whose permissions cover a scope (contract README, "Roles"). A token can
 * only carry scopes its creator's role allows.
 */
const SCOPE_ROLE: Record<TokenScope, Role> = {
	'projects:read': 'viewer',
	'variables:read': 'viewer',
	'members:read': 'viewer',
	'deployments:read': 'viewer',
	'auth:read': 'viewer',
	'billing:read': 'viewer',
	'metrics:read': 'viewer',
	'databases:read': 'developer',
	'projects:write': 'developer',
	'variables:write': 'developer',
	'databases:write': 'developer',
	'deployments:write': 'developer',
	'logs:read': 'developer',
	'auth:write': 'developer',
	'billing:write': 'developer',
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
