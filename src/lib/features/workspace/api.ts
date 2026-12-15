import { api, draftApi, unwrap } from '#lib/api/client.js';
import { keys } from '#lib/api/keys.js';
import type { Workspace } from '#lib/api/types.js';
import { queryOptions } from '@tanstack/svelte-query';

export const metaQuery = () =>
	queryOptions({
		queryKey: keys.meta,
		queryFn: () => unwrap(api.GET('/v1/meta')),
		staleTime: Infinity
	});

export const meQuery = () =>
	queryOptions({
		queryKey: keys.me,
		queryFn: () => unwrap(api.GET('/v1/me')),
		staleTime: 5 * 60_000
	});

/**
 * Polled for the pending-approvals badge: every 30 s while visible, and on window focus. Since
 * WS-06 it also carries the workspace's users, revenue and traffic of the last 30 days.
 */
export const summaryQuery = (workspaceId: string) =>
	queryOptions({
		queryKey: keys.summary(workspaceId),
		queryFn: () =>
			unwrap(
				draftApi.GET('/v1/workspaces/{workspace_id}/summary', {
					params: { path: { workspace_id: workspaceId } }
				})
			),
		staleTime: 15_000,
		refetchInterval: 30_000,
		refetchIntervalInBackground: false
	});

export function createWorkspace(name: string): Promise<Workspace> {
	return unwrap(api.POST('/v1/workspaces', { body: { name } }));
}

export function renameWorkspace(workspaceId: string, name: string): Promise<Workspace> {
	return unwrap(
		api.PATCH('/v1/workspaces/{workspace_id}', {
			params: { path: { workspace_id: workspaceId } },
			body: { name }
		})
	);
}

export async function deleteWorkspace(workspaceId: string, confirmName: string): Promise<void> {
	await unwrap(
		api.DELETE('/v1/workspaces/{workspace_id}', {
			params: { path: { workspace_id: workspaceId } },
			body: { confirm_name: confirmName }
		})
	);
}
