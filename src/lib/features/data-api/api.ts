import { ApiError, draftApi, unwrap, unwrapWithStatus } from '#lib/api/client.js';
import type { components } from '#lib/api/schema-draft.js';
import { queryOptions } from '@tanstack/svelte-query';

type Schemas = components['schemas'];
export type DataApi = Schemas['DataApi'];
export type DataApiUpdate = Schemas['DataApiUpdate'];
/** Every setting as a token asked for it (`data_api.update`). */
export type DataApiSetting = Schemas['DataApiSetting'];
export type DataApiMetrics = Schemas['DataApiMetrics'];
export type MetricsRange = DataApiMetrics['range'];
export type DataApiEnvironment = DataApi['environments'][number];
export type DataApiObject = Schemas['DataApiObject'];
export type DataApiAdvice = Schemas['DataApiAdvice'];
export type ObjectState = DataApiObject['state'];
export type ClosedReason = NonNullable<DataApiObject['reason']>;

/** A server from before the time limits sends none, and counts no requests either. */
export const hasLimits = (api: DataApi | undefined): boolean => api?.anon_timeout_ms !== undefined;

/** Under the project, so invalidating the project refreshes them too. */
export const dataApiKeys = {
	all: (projectId: string) => ['project', projectId, 'data-api'] as const,
	objects: (projectId: string, environmentId: string, schemas?: readonly string[]) =>
		['project', projectId, 'data-api', 'objects', environmentId, ...(schemas ?? [])] as const,
	advice: (projectId: string, environmentId: string) =>
		['project', projectId, 'data-api', 'advice', environmentId] as const,
	metrics: (projectId: string, environmentId: string, range: MetricsRange) =>
		['project', projectId, 'data-api', 'metrics', environmentId, range] as const
};

const projectPath = (projectId: string) => ({ path: { project_id: projectId } });

export const dataApiQuery = (projectId: string) =>
	queryOptions({
		queryKey: dataApiKeys.all(projectId),
		queryFn: () =>
			unwrap(
				draftApi.GET('/v1/projects/{project_id}/data-api', { params: projectPath(projectId) })
			),
		// While an environment is being prepared, look again until it is ready.
		refetchInterval: (query) =>
			query.state.data?.environments.some((env) => env.state === 'preparing') ? 1500 : false
	});

/**
 * What the API's two roles may reach; while it is off, what switching it on would open. `schemas`:
 * these instead of the exposed ones, for what a request would open.
 */
export const dataApiObjectsQuery = (
	projectId: string,
	environmentId: string,
	schemas?: readonly string[]
) =>
	queryOptions({
		queryKey: dataApiKeys.objects(projectId, environmentId, schemas),
		queryFn: () =>
			unwrap(
				draftApi.GET('/v1/projects/{project_id}/data-api/objects', {
					params: {
						...projectPath(projectId),
						query: {
							environment_id: environmentId,
							// One value with commas between the names, as the contract writes a list.
							...(schemas ? { schemas: [schemas.join(',')] } : {})
						}
					}
				})
			)
	});

/** Requests, errors and response times of one environment's address. */
export const dataApiMetricsQuery = (
	projectId: string,
	environmentId: string,
	range: MetricsRange
) =>
	queryOptions({
		queryKey: dataApiKeys.metrics(projectId, environmentId, range),
		queryFn: () =>
			unwrap(
				draftApi.GET('/v1/projects/{project_id}/data-api/metrics', {
					params: { ...projectPath(projectId), query: { environment_id: environmentId, range } }
				})
			),
		staleTime: 30_000,
		refetchInterval: range === '1h' ? 60_000 : false
	});

export const dataApiAdviceQuery = (projectId: string, environmentId: string) =>
	queryOptions({
		queryKey: dataApiKeys.advice(projectId, environmentId),
		queryFn: async () =>
			(
				await unwrap(
					draftApi.GET('/v1/projects/{project_id}/data-api/advice', {
						params: { ...projectPath(projectId), query: { environment_id: environmentId } }
					})
				)
			).data
	});

/**
 * Every write sends the options it does not change as they are: the contract gives them defaults,
 * so leaving one out would set it back. A server that has no time limits is sent none.
 */
export async function updateDataApi(
	projectId: string,
	current: DataApi,
	change: Partial<DataApiUpdate>
): Promise<DataApi> {
	const { status, data } = await unwrapWithStatus(
		draftApi.PATCH('/v1/projects/{project_id}/data-api', {
			params: projectPath(projectId),
			body: {
				auto_rls: current.auto_rls,
				max_rows: current.max_rows,
				anon_exact_count: current.anon_exact_count,
				...(hasLimits(current) && {
					anon_timeout_ms: current.anon_timeout_ms,
					user_timeout_ms: current.user_timeout_ms,
					server_timeout_ms: current.server_timeout_ms
				}),
				...change
			} as DataApiUpdate
		})
	);
	// Only a token's change waits for an admin; a person's is made at once.
	if (status === 202) throw new ApiError({ status, code: 'unknown' });
	return data as DataApi;
}
