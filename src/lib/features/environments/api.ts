import { api, unwrap } from '#lib/api/client.js';
import { keys } from '#lib/api/keys.js';
import type { Environment } from '#lib/api/types.js';
import { queryOptions } from '@tanstack/svelte-query';

/** The API returns production first. */
export const environmentsQuery = (projectId: string) =>
	queryOptions({
		queryKey: keys.environments(projectId),
		queryFn: async () =>
			(
				await unwrap(
					api.GET('/v1/projects/{project_id}/environments', {
						params: { path: { project_id: projectId } }
					})
				)
			).data
	});

export function createEnvironment(projectId: string, name: string): Promise<Environment> {
	return unwrap(
		api.POST('/v1/projects/{project_id}/environments', {
			params: { path: { project_id: projectId } },
			body: { name }
		})
	);
}

export async function deleteEnvironment(environmentId: string): Promise<void> {
	await unwrap(
		api.DELETE('/v1/environments/{environment_id}', {
			params: { path: { environment_id: environmentId } }
		})
	);
}

/** Same rule as the contract: lowercase letters, digits and dashes, max 40 chars. */
export const ENVIRONMENT_NAME = /^[a-z0-9][a-z0-9-]{0,39}$/;
