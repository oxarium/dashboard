import { api, unwrap } from '#lib/api/client.js';
import { keys, type AuditFilters } from '#lib/api/keys.js';
import type { AuditPage } from '#lib/api/types.js';
import { infiniteQueryOptions } from '@tanstack/svelte-query';

/** Where the events come from: one workspace, or the instance itself (fleet, operators). */
export type AuditScope = { kind: 'workspace'; workspaceId: string } | { kind: 'instance' };

function fetchPage(scope: AuditScope, filters: AuditFilters, cursor: string): Promise<AuditPage> {
	const paging = { limit: 100, ...(cursor ? { cursor } : {}) };
	const action = filters.action ? { action: filters.action } : {};
	if (scope.kind === 'instance') {
		// Operators only; anyone else gets 404.
		return unwrap(api.GET('/v1/admin/audit', { params: { query: { ...paging, ...action } } }));
	}
	return unwrap(
		api.GET('/v1/workspaces/{workspace_id}/audit', {
			params: {
				path: { workspace_id: scope.workspaceId },
				query: {
					...paging,
					...action,
					...(filters.actorType ? { actor_type: filters.actorType } : {}),
					...(filters.projectId ? { project_id: filters.projectId } : {})
				}
			}
		})
	);
}

export const auditLogQuery = (scope: AuditScope, filters: AuditFilters) =>
	infiniteQueryOptions({
		queryKey:
			scope.kind === 'workspace'
				? keys.audit(scope.workspaceId, filters)
				: keys.adminAudit(filters),
		queryFn: ({ pageParam }) => fetchPage(scope, filters, pageParam),
		initialPageParam: '',
		getNextPageParam: (last) => last.next_cursor ?? undefined
	});
