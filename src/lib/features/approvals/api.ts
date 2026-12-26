import { api, draftApi, unwrap } from '#lib/api/client.js';
import { keys } from '#lib/api/keys.js';
import type { Approval, ApprovalStatus } from '#lib/api/types.js';
import { infiniteQueryOptions, queryOptions } from '@tanstack/svelte-query';

/**
 * `projectId` narrows to what waits in one project (iteration 4 draft). A server that does not
 * know the filter answers with the workspace's, so callers still check the resource's project.
 */
export const approvalsQuery = (workspaceId: string, status?: ApprovalStatus, projectId?: string) =>
	infiniteQueryOptions({
		queryKey: keys.approvals(workspaceId, status, projectId),
		queryFn: ({ pageParam }) => {
			const query = {
				limit: 50,
				...(status ? { status } : {}),
				...(projectId ? { project_id: projectId } : {}),
				...(pageParam ? { cursor: pageParam } : {})
			};
			return unwrap(
				api.GET('/v1/workspaces/{workspace_id}/approvals', {
					params: { path: { workspace_id: workspaceId }, query }
				})
			);
		},
		initialPageParam: '',
		getNextPageParam: (last) => last.next_cursor ?? undefined,
		staleTime: 10_000
	});

/** One approval, with the whole command or statement that a list has only the beginning of. */
export const approvalQuery = (approvalId: string) =>
	queryOptions({
		queryKey: keys.approval(approvalId),
		queryFn: () =>
			unwrap(
				draftApi.GET('/v1/approvals/{approval_id}', {
					params: { path: { approval_id: approvalId } }
				})
			),
		staleTime: 60_000
	});

/**
 * A decision goes on when the page is left right after the click (a reload, another address, the
 * tab closed): the browser keeps the request alive instead of cancelling it with the page.
 */
export function approve(approvalId: string): Promise<Approval> {
	return unwrap(
		api.POST('/v1/approvals/{approval_id}/approve', {
			params: { path: { approval_id: approvalId } },
			keepalive: true
		})
	);
}

export function reject(approvalId: string, note: string): Promise<Approval> {
	const trimmed = note.trim();
	return unwrap(
		api.POST('/v1/approvals/{approval_id}/reject', {
			params: { path: { approval_id: approvalId } },
			body: trimmed ? { note: trimmed } : {},
			keepalive: true
		})
	);
}
