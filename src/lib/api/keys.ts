import type { ApprovalStatus, NodeHealth, Pool } from './types';

export type AuditFilters = {
	action?: string;
	actorType?: 'account' | 'token' | 'system';
	projectId?: string;
};

export type NodeFilters = { pool?: Pool; health?: NodeHealth; includeRemoved?: boolean };

/**
 * Query keys. Hierarchical so that invalidating a parent (e.g. a workspace) refreshes
 * everything below it.
 */
export const keys = {
	meta: ['meta'] as const,
	me: ['me'] as const,
	sessions: ['me', 'sessions'] as const,
	workspace: (workspaceId: string) => ['workspace', workspaceId] as const,
	summary: (workspaceId: string) => ['workspace', workspaceId, 'summary'] as const,
	workspaceExports: (workspaceId: string) => ['workspace', workspaceId, 'exports'] as const,
	projects: (workspaceId: string) => ['workspace', workspaceId, 'projects'] as const,
	members: (workspaceId: string) => ['workspace', workspaceId, 'members'] as const,
	invitations: (workspaceId: string) => ['workspace', workspaceId, 'invitations'] as const,
	tokens: (workspaceId: string) => ['workspace', workspaceId, 'tokens'] as const,
	approvals: (workspaceId: string, status?: ApprovalStatus | 'decided', projectId?: string) =>
		projectId
			? (['workspace', workspaceId, 'approvals', status ?? 'all', projectId] as const)
			: (['workspace', workspaceId, 'approvals', status ?? 'all'] as const),
	approvalsAll: (workspaceId: string) => ['workspace', workspaceId, 'approvals'] as const,
	approval: (approvalId: string) => ['approval', approvalId, 'whole'] as const,
	audit: (workspaceId: string, filters: AuditFilters) =>
		['workspace', workspaceId, 'audit', filters] as const,
	project: (projectId: string) => ['project', projectId] as const,
	environments: (projectId: string) => ['project', projectId, 'environments'] as const,
	/** Every environment's summary of the project sits under `projectSummaries`. */
	projectSummaries: (projectId: string) => ['project', projectId, 'summary'] as const,
	projectSummary: (projectId: string, environmentId: string | undefined) =>
		['project', projectId, 'summary', environmentId ?? 'production'] as const,
	variables: (environmentId: string) => ['environment', environmentId, 'variables'] as const,
	invitationPreview: (token: string) => ['invitation', token] as const,
	// Servers area. Everything under ['fleet'] is refreshed together after a change.
	fleet: ['fleet'] as const,
	overview: ['fleet', 'overview'] as const,
	nodes: (filters: NodeFilters) => ['fleet', 'nodes', filters] as const,
	nodesAll: ['fleet', 'nodes'] as const,
	node: (nodeId: string) => ['fleet', 'node', nodeId] as const,
	joinTokens: ['fleet', 'join-tokens'] as const,
	workloads: ['fleet', 'workloads'] as const,
	workload: (workloadId: string) => ['fleet', 'workload', workloadId] as const,
	operators: ['fleet', 'operators'] as const,
	adminAudit: (filters: AuditFilters) => ['fleet', 'audit', filters] as const
	// Database keys live in features/databases/keys.ts (kept out of the app shell).
};
