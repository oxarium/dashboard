import { api, draftApi, unwrap } from '#lib/api/client.js';
import { keys } from '#lib/api/keys.js';
import type { Workspace } from '#lib/api/types.js';
import type { Currency, PlatformPlanName } from '#lib/features/platform/api.js';
import { queryOptions } from '@tanstack/svelte-query';

// Typed by the draft: `edition` and `sign_in_methods` arrive with the cloud edition.
export const metaQuery = () =>
	queryOptions({
		queryKey: keys.meta,
		queryFn: () => unwrap(draftApi.GET('/v1/meta')),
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

/**
 * On the cloud a workspace starts on a plan. A paid one comes back `pending_payment` with the
 * checkout of its first period (platform-billing.md "Prepaid plans").
 */
export function createWorkspaceOnPlan(name: string, plan: PlatformPlanName, currency: Currency) {
	return unwrap(draftApi.POST('/v1/workspaces', { body: { name, plan, currency } }));
}

/** How far a workspace is: `pending_payment` until its first period is paid. */
export const workspaceStatus = (workspace: Workspace) =>
	(workspace as { status?: 'active' | 'pending_payment' | 'grace' | 'suspended' }).status ??
	'active';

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
