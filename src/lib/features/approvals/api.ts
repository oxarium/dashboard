import { api, unwrap } from '#lib/api/client.js';
import { keys } from '#lib/api/keys.js';
import type { Approval, ApprovalStatus } from '#lib/api/types.js';
import { infiniteQueryOptions } from '@tanstack/svelte-query';

export const approvalsQuery = (workspaceId: string, status?: ApprovalStatus) =>
	infiniteQueryOptions({
		queryKey: keys.approvals(workspaceId, status),
		queryFn: ({ pageParam }) =>
			unwrap(
				api.GET('/v1/workspaces/{workspace_id}/approvals', {
					params: {
						path: { workspace_id: workspaceId },
						query: {
							limit: 50,
							...(status ? { status } : {}),
							...(pageParam ? { cursor: pageParam } : {})
						}
					}
				})
			),
		initialPageParam: '',
		getNextPageParam: (last) => last.next_cursor ?? undefined,
		staleTime: 10_000
	});

export function approve(approvalId: string): Promise<Approval> {
	return unwrap(
		api.POST('/v1/approvals/{approval_id}/approve', {
			params: { path: { approval_id: approvalId } }
		})
	);
}

export function reject(approvalId: string, note: string): Promise<Approval> {
	const trimmed = note.trim();
	return unwrap(
		api.POST('/v1/approvals/{approval_id}/reject', {
			params: { path: { approval_id: approvalId } },
			body: trimmed ? { note: trimmed } : {}
		})
	);
}
