import { draftApi, unwrap, unwrapApplied } from '#lib/api/client.js';
import type { components } from '#lib/api/schema-draft.js';
import type { MetricsRange } from '#lib/api/types.js';
import { queryOptions } from '@tanstack/svelte-query';

type Schemas = components['schemas'];
export type DataApi = Schemas['DataApi'];
export type DataApiUpdate = Schemas['DataApiUpdate'];
export type DataApiEnvironment = DataApi['environments'][number];
export type DataApiObject = Schemas['DataApiObject'];
export type DataApiAdvice = Schemas['DataApiAdvice'];
export type DataApiMetrics = Schemas['DataApiMetrics'];
export type ObjectState = DataApiObject['state'];
export type ClosedReason = NonNullable<DataApiObject['reason']>;

/** Under the project, so invalidating the project refreshes them too. */
export const dataApiKeys = {
	all: (projectId: string) => ['project', projectId, 'data-api'] as const,
	objects: (projectId: string, environmentId: string) =>
		['project', projectId, 'data-api', 'objects', environmentId] as const,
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

/** What the API's two roles may reach; while it is off, what switching it on would open. */
export const dataApiObjectsQuery = (projectId: string, environmentId: string) =>
	queryOptions({
		queryKey: dataApiKeys.objects(projectId, environmentId),
		queryFn: () =>
			unwrap(
				draftApi.GET('/v1/projects/{project_id}/data-api/objects', {
					params: { ...projectPath(projectId), query: { environment_id: environmentId } }
				})
			)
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

/** Requests, errors and the time of the answers, over the same steps as the database's own figures. */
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

/**
 * Every write sends the options it does not change as they are: the contract gives them
 * defaults, so leaving one out would set it back.
 */
export const updateDataApi = (
	projectId: string,
	current: DataApi,
	change: Partial<DataApiUpdate>
): Promise<DataApi> =>
	unwrapApplied(
		draftApi.PATCH('/v1/projects/{project_id}/data-api', {
			params: projectPath(projectId),
			body: {
				auto_rls: current.auto_rls,
				max_rows: current.max_rows,
				anon_exact_count: current.anon_exact_count,
				anon_timeout_ms: current.anon_timeout_ms,
				user_timeout_ms: current.user_timeout_ms,
				server_timeout_ms: current.server_timeout_ms,
				...change
			}
		})
	);
