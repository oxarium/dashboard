import type { TokenScope } from '#lib/api/types.js';
import { m } from '#lib/paraglide/messages.js';

export const SCOPE_LABEL: Record<TokenScope, () => string> = {
	'projects:read': m.scope_projects_read,
	'projects:write': m.scope_projects_write,
	'variables:read': m.scope_variables_read,
	'variables:write': m.scope_variables_write,
	'approvals:read': m.scope_approvals_read,
	'audit:read': m.scope_audit_read,
	'members:read': m.scope_members_read
};

export const DEFAULT_SCOPES: TokenScope[] = ['projects:read', 'variables:read'];

export const EXPIRY_OPTIONS = [30, 90, 365, 0] as const;
export type Expiry = (typeof EXPIRY_OPTIONS)[number];
