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
	'sandboxes:run': m.scope_sandboxes_run,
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

/**
 * For an AI agent (Claude Code through the MCP server, a CI bot): it reads what explains a fault
 * (deployments, logs, variables, the databases' schema, metrics), deploys, and tries code out in
 * sandboxes, which get nothing of the project; it changes nothing else and sees no customers
 * (sign-in), payments, members or audit log: one tick adds any.
 */
export const AGENT_SCOPES: TokenScope[] = [
	'projects:read',
	'deployments:read',
	'deployments:write',
	'sandboxes:run',
	'logs:read',
	'variables:read',
	'databases:read',
	'metrics:read'
];

/** What most tokens are made for: a whole set at once, above the single permissions. */
export const SCOPE_SETS = [
	{ id: 'deploy', label: m.tokens_for_deploy, scopes: DEPLOY_SCOPES },
	{ id: 'agent', label: m.tokens_for_agent, scopes: AGENT_SCOPES },
	{ id: 'read', label: m.tokens_for_read, scopes: DEFAULT_SCOPES }
] as const;

/**
 * The permissions as the form shows them: one row per area, a box to read and one to change
 * (`null` where the area has only one of them). Every scope stands in exactly one place.
 */
export const SCOPE_AREAS: readonly {
	id: string;
	label: () => string;
	read: TokenScope | null;
	change: TokenScope | null;
}[] = [
	{ id: 'projects', label: m.scope_area_projects, read: 'projects:read', change: 'projects:write' },
	{
		id: 'deployments',
		label: m.scope_area_deployments,
		read: 'deployments:read',
		change: 'deployments:write'
	},
	{ id: 'sandboxes', label: m.sandboxes_title, read: null, change: 'sandboxes:run' },
	{ id: 'logs', label: m.scope_area_logs, read: 'logs:read', change: null },
	{
		id: 'variables',
		label: m.scope_area_variables,
		read: 'variables:read',
		change: 'variables:write'
	},
	{
		id: 'databases',
		label: m.scope_area_databases,
		read: 'databases:read',
		change: 'databases:write'
	},
	{ id: 'auth', label: m.scope_area_auth, read: 'auth:read', change: 'auth:write' },
	{ id: 'billing', label: m.scope_area_billing, read: 'billing:read', change: 'billing:write' },
	{ id: 'metrics', label: m.scope_area_metrics, read: 'metrics:read', change: null },
	{ id: 'members', label: m.scope_area_members, read: 'members:read', change: null },
	{ id: 'approvals', label: m.scope_area_approvals, read: 'approvals:read', change: null },
	{ id: 'audit', label: m.scope_area_audit, read: 'audit:read', change: null }
];

/**
 * A box ticked or cleared: changing an area means reading it too, so ticking "Change" ticks
 * "Read", and clearing "Read" clears "Change".
 */
export function toggleScope(
	scopes: readonly TokenScope[],
	scope: TokenScope,
	checked: boolean
): TokenScope[] {
	const area = SCOPE_AREAS.find((a) => a.read === scope || a.change === scope);
	const next = new Set(scopes);
	if (checked) {
		next.add(scope);
		if (area?.change === scope && area.read) next.add(area.read);
	} else {
		next.delete(scope);
		if (area?.read === scope && area.change) next.delete(area.change);
	}
	return [...next];
}

/** The set that `scopes` is exactly, or null for a choice of one's own. */
export function scopeSet(
	scopes: readonly TokenScope[],
	known: (scope: TokenScope) => boolean = () => true
): (typeof SCOPE_SETS)[number]['id'] | null {
	const same = (set: readonly TokenScope[]) => {
		const offered = set.filter(known);
		return offered.length === scopes.length && offered.every((scope) => scopes.includes(scope));
	};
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
	'sandboxes:run': 'developer',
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
