// Compute pillar (PRD DP-01…DP-11), as drafted in the contract's iteration 4 (`compute.md`).
// Typed by the draft schema until it is merged; called only when `/v1/meta` lists `compute`.
import { draftApi, unwrap, unwrapWithStatus } from '#lib/api/client.js';
import type { components } from '#lib/api/schema-draft.js';
import { documentVisible } from '#lib/features/fleet/live.js';
import { infiniteQueryOptions, queryOptions } from '@tanstack/svelte-query';
import './errors';

type Schemas = components['schemas'];
export type ServiceKind = Schemas['ServiceKind'];
export type ServiceStatus = Schemas['ServiceStatus'];
export type ServiceRuntime = Schemas['ServiceRuntime'];
export type ServiceInstance = Schemas['ServiceInstance'];
export type UpdateServiceRuntime = Schemas['UpdateServiceRuntimeRequest'];
export type CronRun = Schemas['CronRun'];
export type Deployment = Schemas['Deployment'];
export type DeploymentStatus = Schemas['DeploymentStatus'];
export type DeploymentBuild = Schemas['DeploymentBuild'];
export type MigrationPlan = Schemas['MigrationPlan'];
export type Domain = Schemas['Domain'];
export type DomainStatus = Schemas['DomainStatus'];
export type DnsRecord = Schemas['DnsRecord'];
export type LogLine = Schemas['LogLine'];
export type LogStream = Schemas['LogStream'];
export type LogPage = Schemas['LogPage'];

/** A deployment that is still moving; its page polls until none is left. */
export const IN_FLIGHT: ReadonlySet<DeploymentStatus> = new Set([
	'awaiting_upload',
	'queued',
	'building',
	'planned',
	'migrating',
	'releasing'
]);
const BEFORE_RELEASE: ReadonlySet<DeploymentStatus> = new Set([
	'awaiting_upload',
	'queued',
	'building',
	'planned',
	'awaiting_approval'
]);
/**
 * `cancel` works until migrations start, and for an app's update as long as it only waits for its
 * images (compute.md, "One at a time").
 */
export const canCancel = (one: Pick<Deployment, 'status' | 'awaited_images'>): boolean =>
	BEFORE_RELEASE.has(one.status) || Boolean(one.awaited_images);

export const computeKeys = {
	all: (environmentId: string) => ['environment', environmentId, 'compute'] as const,
	services: (environmentId: string) =>
		['environment', environmentId, 'compute', 'services'] as const,
	disks: (environmentId: string) => ['environment', environmentId, 'compute', 'disks'] as const,
	deployments: (environmentId: string) =>
		['environment', environmentId, 'compute', 'deployments'] as const,
	deployment: (deploymentId: string) => ['deployment', deploymentId] as const,
	deploymentLogs: (deploymentId: string) => ['deployment', deploymentId, 'logs'] as const,
	domains: (environmentId: string) => ['environment', environmentId, 'compute', 'domains'] as const,
	runs: (environmentId: string, serviceId: string) =>
		['environment', environmentId, 'compute', 'runs', serviceId] as const,
	logs: (environmentId: string, filter: LogFilter) =>
		['environment', environmentId, 'compute', 'logs', filter] as const
};

const environment = (environmentId: string) => ({ path: { environment_id: environmentId } });

/** Poll every `ms` while `active()` and the tab is visible; otherwise not at all. */
const while_ = (active: () => boolean, ms: number) => () =>
	active() && documentVisible() ? ms : (false as const);

const STARTING: ReadonlySet<ServiceStatus> = new Set(['starting', 'degraded']);

export const servicesQuery = (environmentId: string) =>
	queryOptions({
		queryKey: computeKeys.services(environmentId),
		queryFn: async () =>
			(
				await unwrap(
					draftApi.GET('/v1/environments/{environment_id}/services', {
						params: environment(environmentId)
					})
				)
			).data,
		staleTime: 5_000,
		// Instances coming up change on their own; settled services are refreshed on focus.
		refetchInterval: (query) =>
			while_(() => (query.state.data ?? []).some((s) => STARTING.has(s.status)), 3_000)()
	});

export const deploymentsQuery = (environmentId: string) =>
	infiniteQueryOptions({
		queryKey: computeKeys.deployments(environmentId),
		queryFn: ({ pageParam }) =>
			unwrap(
				draftApi.GET('/v1/environments/{environment_id}/deployments', {
					params: {
						...environment(environmentId),
						query: { limit: 20, ...(pageParam ? { cursor: pageParam } : {}) }
					}
				})
			),
		initialPageParam: '',
		getNextPageParam: (last) => last.next_cursor ?? undefined,
		staleTime: 5_000,
		refetchInterval: (query) =>
			while_(
				() => (query.state.data?.pages[0]?.data ?? []).some((d) => IN_FLIGHT.has(d.status)),
				2_000
			)()
	});

export const deploymentQuery = (deploymentId: string) =>
	queryOptions({
		queryKey: computeKeys.deployment(deploymentId),
		queryFn: () =>
			unwrap(
				draftApi.GET('/v1/deployments/{deployment_id}', {
					params: { path: { deployment_id: deploymentId } }
				})
			),
		staleTime: 2_000,
		refetchInterval: (query) =>
			while_(() => Boolean(query.state.data && IN_FLIGHT.has(query.state.data.status)), 2_000)()
	});

/** The last lines of a build come a little after its end, at most this much. */
const LAST_LINES_MS = 2 * 60_000;
type Ends = Pick<Deployment, 'status' | 'finished_at'>;
export const linesStillCome = ({ status, finished_at }: Ends, now = Date.now()): boolean =>
	IN_FLIGHT.has(status) || (finished_at !== null && now - Date.parse(finished_at) < LAST_LINES_MS);

/**
 * Build, migration and release-command output from its end, where the reason for a failure
 * stands: the newest line first, and with each further page those before.
 */
export const deploymentLogsQuery = (deployment: Ends & Pick<Deployment, 'id'>) =>
	infiniteQueryOptions({
		queryKey: computeKeys.deploymentLogs(deployment.id),
		queryFn: ({ pageParam }) =>
			unwrap(
				draftApi.GET('/v1/deployments/{deployment_id}/logs', {
					params: {
						path: { deployment_id: deployment.id },
						query: {
							limit: 500,
							direction: 'backward',
							...(pageParam ? { cursor: pageParam } : {})
						}
					}
				})
			),
		initialPageParam: '',
		getNextPageParam: (last) => last.next_cursor ?? undefined,
		staleTime: 2_000,
		// Every page is asked for again: the more there are, the slower.
		refetchInterval: (query) =>
			while_(() => linesStillCome(deployment), 2_000 * (query.state.data?.pages.length ?? 1))()
	});

export const domainsQuery = (environmentId: string) =>
	queryOptions({
		queryKey: computeKeys.domains(environmentId),
		queryFn: async () =>
			(
				await unwrap(
					draftApi.GET('/v1/environments/{environment_id}/domains', {
						params: environment(environmentId)
					})
				)
			).data,
		staleTime: 10_000,
		// A domain being verified or issued moves without us; the platform re-checks on its own.
		refetchInterval: (query) =>
			while_(
				() => (query.state.data ?? []).some((d) => d.status !== 'active' && d.status !== 'failed'),
				5_000
			)()
	});

export const cronRunsQuery = (environmentId: string, serviceId: string) =>
	queryOptions({
		queryKey: computeKeys.runs(environmentId, serviceId),
		queryFn: async () =>
			(
				await unwrap(
					draftApi.GET('/v1/environments/{environment_id}/services/{service_id}/runs', {
						params: { path: { environment_id: environmentId, service_id: serviceId } }
					})
				)
			).data,
		staleTime: 5_000
	});

export const LOG_RANGES = ['15m', '1h', '6h', '24h', '7d'] as const;
export type LogRange = (typeof LOG_RANGES)[number];
const RANGE_MS: Record<LogRange, number> = {
	'15m': 15 * 60_000,
	'1h': 3_600_000,
	'6h': 6 * 3_600_000,
	'24h': 24 * 3_600_000,
	'7d': 7 * 24 * 3_600_000
};

export type LogFilter = {
	serviceId: string;
	stream: LogStream | '';
	query: string;
	range: LogRange;
};

/** Runtime logs, newest first; each page continues the bounded scan further back. */
export const logsQuery = (environmentId: string, filter: LogFilter) =>
	infiniteQueryOptions({
		queryKey: computeKeys.logs(environmentId, filter),
		queryFn: ({ pageParam }) =>
			unwrap(
				draftApi.GET('/v1/environments/{environment_id}/logs', {
					params: {
						...environment(environmentId),
						query: {
							limit: 200,
							direction: 'backward',
							since: new Date(Date.now() - RANGE_MS[filter.range]).toISOString(),
							...(filter.serviceId ? { service_id: filter.serviceId } : {}),
							...(filter.stream ? { stream: filter.stream } : {}),
							...(filter.query.trim() ? { q: filter.query.trim() } : {}),
							...(pageParam ? { cursor: pageParam } : {})
						}
					}
				})
			),
		initialPageParam: '',
		getNextPageParam: (last) => last.next_cursor ?? undefined,
		staleTime: 5_000
	});

/** The previous ready deployment, or the one given. Never needs approval; always audited. */
export function rollback(environmentId: string, deploymentId?: string): Promise<Deployment> {
	return unwrap(
		draftApi.POST('/v1/environments/{environment_id}/rollback', {
			params: environment(environmentId),
			body: deploymentId ? { deployment_id: deploymentId } : {}
		})
	);
}

/** Releases a ready preview deployment to production (the default target). */
export function promote(deploymentId: string): Promise<Deployment> {
	return unwrap(
		draftApi.POST('/v1/deployments/{deployment_id}/promote', {
			params: { path: { deployment_id: deploymentId } },
			body: {}
		})
	);
}

export function cancelDeployment(deploymentId: string): Promise<Deployment> {
	return unwrap(
		draftApi.POST('/v1/deployments/{deployment_id}/cancel', {
			params: { path: { deployment_id: deploymentId } }
		})
	);
}

/** Rolling restart with the same images and the current variables. */
export async function restart(environmentId: string, serviceIds?: string[]): Promise<void> {
	await unwrap(
		draftApi.POST('/v1/environments/{environment_id}/restart', {
			params: environment(environmentId),
			body: serviceIds ? { service_ids: serviceIds } : {}
		})
	);
}

/** The disks went with a lost server and do not come back: the services begin with empty ones. */
export async function restartEmpty(environmentId: string): Promise<void> {
	await unwrap(
		draftApi.POST('/v1/environments/{environment_id}/restart', {
			params: environment(environmentId),
			body: { empty_disks: true }
		})
	);
}

const service = (environmentId: string, serviceId: string) => ({
	params: { path: { environment_id: environmentId, service_id: serviceId } }
});

/** Pauses a deployed service: its settings stay, and visits do not wake it. */
export function pauseService(environmentId: string, serviceId: string): Promise<ServiceRuntime> {
	return unwrap(
		draftApi.POST(
			'/v1/environments/{environment_id}/services/{service_id}/pause',
			service(environmentId, serviceId)
		)
	);
}

/**
 * Resumes a paused service, or ends the notice that it is about to be paused. On Free it is
 * `409 free_active_limit` while the account already runs its two projects.
 */
export function resumeService(environmentId: string, serviceId: string): Promise<ServiceRuntime> {
	return unwrap(
		draftApi.POST(
			'/v1/environments/{environment_id}/services/{service_id}/resume',
			service(environmentId, serviceId)
		)
	);
}

/** `held`: a production change by a token waits for approval; people get the change at once. */
export async function updateRuntime(
	environmentId: string,
	serviceId: string,
	body: UpdateServiceRuntime
): Promise<{ held: boolean }> {
	const { status } = await unwrapWithStatus(
		draftApi.PATCH('/v1/environments/{environment_id}/services/{service_id}', {
			params: { path: { environment_id: environmentId, service_id: serviceId } },
			body
		})
	);
	return { held: status === 202 };
}

/** Operators only: the tier decides how large the service may be and whether it may stay awake. */
export const setServiceTier = (
	environmentId: string,
	serviceId: string,
	tier: ServiceRuntime['tier']
): Promise<ServiceRuntime> =>
	unwrap(
		draftApi.PATCH('/v1/admin/environments/{environment_id}/services/{service_id}', {
			params: { path: { environment_id: environmentId, service_id: serviceId } },
			body: { tier }
		})
	);

export async function runNow(environmentId: string, serviceId: string): Promise<{ held: boolean }> {
	const { status } = await unwrapWithStatus(
		draftApi.POST('/v1/environments/{environment_id}/services/{service_id}/runs', {
			params: { path: { environment_id: environmentId, service_id: serviceId } }
		})
	);
	return { held: status === 202 };
}

/** Lower-case DNS name with at least two labels, no wildcard. */
export const HOSTNAME = /^(?=.{4,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;

export function addDomain(
	environmentId: string,
	hostname: string,
	serviceId: string
): Promise<Domain> {
	return unwrap(
		draftApi.POST('/v1/environments/{environment_id}/domains', {
			params: environment(environmentId),
			body: { hostname, service_id: serviceId }
		})
	);
}

export function verifyDomain(domainId: string): Promise<Domain> {
	return unwrap(
		draftApi.POST('/v1/domains/{domain_id}/verify', { params: { path: { domain_id: domainId } } })
	);
}

export async function removeDomain(domainId: string): Promise<void> {
	await unwrap(
		draftApi.DELETE('/v1/domains/{domain_id}', { params: { path: { domain_id: domainId } } })
	);
}
