import { api, unwrap } from '#lib/api/client.js';
import { keys } from '#lib/api/keys.js';
import type { Project } from '#lib/api/types.js';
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
