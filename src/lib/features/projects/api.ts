import { api, draftApi, unwrap } from '#lib/api/client.js';
import { keys } from '#lib/api/keys.js';
import type { Project } from '#lib/api/types.js';
import { infiniteQueryOptions, queryOptions } from '@tanstack/svelte-query';

/**
 * What goes with a project when it is deleted, as the counting job last counted it: the accounts
 * of its users (they end, auth.md "An account ends in one place") and its databases.
 */
export const projectEndQuery = (projectId: string) =>
	queryOptions({
		queryKey: ['project', projectId, 'end'],
		queryFn: async () => {
			const summary = await unwrap(
				draftApi.GET('/v1/projects/{project_id}/summary', {
					params: { path: { project_id: projectId } }
				})
			);
			return { users: summary.auth?.users ?? 0, databases: summary.databases.length };
		},
		staleTime: 5_000
	});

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

/**
 * Every project of a workspace, to choose one of them. Pages through the list; 20 pages of 50 cover
 * the 500 that a list may name.
 */
export const allProjectsQuery = (workspaceId: string) =>
	queryOptions({
		queryKey: [...keys.projects(workspaceId), 'all'] as const,
		queryFn: async () => {
			const projects: Project[] = [];
			let cursor = '';
			for (let page = 0; page < 20; page++) {
				const answer = await unwrap(
					api.GET('/v1/workspaces/{workspace_id}/projects', {
						params: {
							path: { workspace_id: workspaceId },
							query: { limit: 50, ...(cursor ? { cursor } : {}) }
						}
					})
				);
				projects.push(...answer.data);
				if (!answer.next_cursor) break;
				cursor = answer.next_cursor;
			}
			return projects;
		},
		staleTime: 30_000
	});

/** As id → name, for lists that name projects by id (a shared attribute's writers). */
export const projectNamesQuery = (workspaceId: string) =>
	queryOptions({
		...allProjectsQuery(workspaceId),
		select: (projects) => new Map(projects.map((one) => [one.id, one.name]))
	});
