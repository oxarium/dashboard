import { api, unwrap } from '#lib/api/client.js';
import { keys } from '#lib/api/keys.js';
import type { Project, ProjectSummary } from '#lib/api/types.js';
import { documentVisible } from '#lib/features/fleet/live.js';
import { infiniteQueryOptions, queryOptions } from '@tanstack/svelte-query';

export const projectsQuery = (workspaceId: string) =>
	infiniteQueryOptions({
		queryKey: keys.projects(workspaceId),
		queryFn: ({ pageParam }) =>
			unwrap(
				api.GET('/v1/workspaces/{workspace_id}/projects', {
					params: {
						path: { workspace_id: workspaceId },
						query: { limit: 50, ...(pageParam ? { cursor: pageParam } : {}) }
					}
				})
			),
		initialPageParam: '',
		getNextPageParam: (last) => last.next_cursor ?? undefined
	});

export const projectQuery = (projectId: string) =>
	queryOptions({
		queryKey: keys.project(projectId),
		queryFn: () =>
			unwrap(api.GET('/v1/projects/{project_id}', { params: { path: { project_id: projectId } } }))
	});

/** Deployment states that move on without anyone doing anything. */
const DEPLOYING: ReadonlySet<string> = new Set([
	'queued',
	'building',
	'planned',
	'migrating',
	'releasing'
]);
/** Database states that settle by themselves. */
const SETTLING: ReadonlySet<string> = new Set(['provisioning', 'restoring', 'moving', 'deleting']);

/** True while something on the Overview is about to change, so the page keeps asking. */
export function summaryMoving(
	summary: Pick<ProjectSummary, 'compute' | 'databases'> | undefined
): boolean {
	if (!summary) return false;
	const deployment = summary.compute?.latest_deployment;
	return (
		Boolean(deployment && DEPLOYING.has(deployment.status)) ||
		summary.databases.some((database) => SETTLING.has(database.status))
	);
}

/**
 * The project Overview in one request: status and counts per pillar for one environment (the
 * production one when none is given), plus every environment's database. The server caches it
 * for 5 seconds, so that is also how fresh the page keeps it.
 */
export const projectSummaryQuery = (projectId: string, environmentId?: string) =>
	queryOptions({
		queryKey: keys.projectSummary(projectId, environmentId),
		queryFn: () =>
			unwrap(
				api.GET('/v1/projects/{project_id}/summary', {
					params: {
						path: { project_id: projectId },
						query: environmentId ? { environment_id: environmentId } : {}
					}
				})
			),
		staleTime: 5_000,
		refetchInterval: (query): number | false =>
			documentVisible() && summaryMoving(query.state.data) ? 5_000 : false
	});

export function createProject(workspaceId: string, name: string): Promise<Project> {
	return unwrap(
		api.POST('/v1/workspaces/{workspace_id}/projects', {
			params: { path: { workspace_id: workspaceId } },
			body: { name }
		})
	);
}

export function renameProject(projectId: string, name: string): Promise<Project> {
	return unwrap(
		api.PATCH('/v1/projects/{project_id}', {
			params: { path: { project_id: projectId } },
			body: { name }
		})
	);
}

export async function deleteProject(projectId: string, confirmName: string): Promise<void> {
	await unwrap(
		api.DELETE('/v1/projects/{project_id}', {
			params: { path: { project_id: projectId } },
			body: { confirm_name: confirmName }
		})
	);
}
