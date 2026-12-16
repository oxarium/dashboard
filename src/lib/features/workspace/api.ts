import { api, draftApi, unwrap } from '#lib/api/client.js';
import { keys } from '#lib/api/keys.js';
import { queryClient } from '#lib/api/query-client.js';
import type { MeResponse, Workspace } from '#lib/api/types.js';
import type { components } from '#lib/api/schema-draft.js';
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
export const summaryQuery = (workspaceId: string, range: '7d' | '30d' = '30d') =>
	queryOptions({
		// The 30-day answer keeps the plain key (the badges and the cards share it).
		queryKey: range === '30d' ? keys.summary(workspaceId) : [...keys.summary(workspaceId), range],
		queryFn: () =>
			unwrap(
				draftApi.GET('/v1/workspaces/{workspace_id}/summary', {
					params: {
						path: { workspace_id: workspaceId },
						...(range === '30d' ? {} : { query: { range } })
					}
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

type WorkspaceState = 'active' | 'pending_payment' | 'grace' | 'suspended' | 'pending_deletion';

/**
 * How far a workspace is: `pending_payment` until its first period is paid, `pending_deletion`
 * from its deletion until it is restored or purged (leaving.md).
 */
export const workspaceStatus = (workspace: Workspace) =>
	(workspace as { status?: WorkspaceState }).status ?? 'active';

/** When a workspace pending deletion is purged (leaving.md); null otherwise. */
export const purgeAt = (workspace: Workspace) =>
	(workspace as { purge_at?: string | null }).purge_at ?? null;

/** Puts a workspace the API answered with into the signed-in account's list. */
export function rememberWorkspace(updated: Workspace) {
	queryClient.setQueryData<MeResponse>(keys.me, (me) =>
		me
			? {
					...me,
					workspaces: me.workspaces.map((w) => (w.id === updated.id ? { ...w, ...updated } : w))
				}
			: me
	);
}

export function renameWorkspace(workspaceId: string, name: string): Promise<Workspace> {
	return unwrap(
		api.PATCH('/v1/workspaces/{workspace_id}', {
			params: { path: { workspace_id: workspaceId } },
			body: { name }
		})
	);
}

/**
 * Schedules the deletion (leaving.md): the workspace comes back `pending_deletion` with
 * `purge_at`, its projects stop serving, and it can be restored until then.
 */
export function deleteWorkspace(workspaceId: string, confirmName: string): Promise<Workspace> {
	return unwrap(
		draftApi.DELETE('/v1/workspaces/{workspace_id}', {
			params: { path: { workspace_id: workspaceId } },
			body: { confirm_name: confirmName }
		})
	);
}

/** Cancels a scheduled deletion (owner), before `purge_at`. */
export function restoreWorkspace(workspaceId: string): Promise<Workspace> {
	return unwrap(
		draftApi.POST('/v1/workspaces/{workspace_id}/restore', {
			params: { path: { workspace_id: workspaceId } }
		})
	);
}

export type WorkspaceExport = components['schemas']['WorkspaceExport'];

/** The workspace's data exports, newest first (owner); polled while one is being prepared. */
export const exportsQuery = (workspaceId: string) =>
	queryOptions({
		queryKey: keys.workspaceExports(workspaceId),
		queryFn: async () =>
			(
				await unwrap(
					draftApi.GET('/v1/workspaces/{workspace_id}/exports', {
						params: { path: { workspace_id: workspaceId } }
					})
				)
			).data,
		refetchInterval: (query) =>
			query.state.data?.some((e) => e.status === 'preparing') ? 10_000 : false
	});

/** One export a day (`429 rate_limited`); `501 not_supported` without backup storage. */
export function requestExport(workspaceId: string): Promise<WorkspaceExport> {
	return unwrap(
		draftApi.POST('/v1/workspaces/{workspace_id}/exports', {
			params: { path: { workspace_id: workspaceId } }
		})
	);
}
