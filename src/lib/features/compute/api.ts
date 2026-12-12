// Compute pillar (PRD: DP-01…DP-11). Proposed API, not in the contract yet: see #lib/api/preview.
import { preview, type Page } from '#lib/api/preview.js';
import type { Actor } from '#lib/api/types.js';
import { documentVisible } from '#lib/features/fleet/live.js';
import { infiniteQueryOptions, queryOptions } from '@tanstack/svelte-query';

export type ServiceKind = 'web' | 'api' | 'worker' | 'cron';
export type ServiceStatus = 'running' | 'sleeping' | 'deploying' | 'failed' | 'stopped';
export type DeploymentStatus =
	'queued' | 'building' | 'deploying' | 'live' | 'failed' | 'superseded' | 'rolled_back';
export type DeploymentSource = 'git' | 'cli' | 'mcp';
export type DeploymentFailure =
	'build_failed' | 'health_check_failed' | 'out_of_memory' | 'timeout';

export type Deployment = {
	id: string;
	service_id: string;
	service_name: string;
	status: DeploymentStatus;
	source: DeploymentSource;
	commit: { sha: string; message: string; branch: string } | null;
	failure: DeploymentFailure | null;
	created_by: Actor;
	created_at: string;
	finished_at: string | null;
	duration_ms: number | null;
};

export type Service = {
	id: string;
	environment_id: string;
	name: string;
	kind: ServiceKind;
	status: ServiceStatus;
	/** Public address of a web or api service; workers and cron jobs have none. */
	url: string | null;
	framework: string | null;
	/** Cron expression (UTC), cron services only. */
	schedule: string | null;
	replicas: { desired: number; ready: number };
	limits: { cpu_millis: number; memory_bytes: number };
	/** Last report; null while sleeping or stopped. */
	usage: { cpu_millis: number; memory_bytes: number } | null;
	/** Sleeps when idle and wakes on the next request (DP-10). */
	scale_to_zero: boolean;
	last_request_at: string | null;
	deployment: Deployment | null;
	created_at: string;
};

export type DomainStatus = 'pending_dns' | 'issuing_certificate' | 'active' | 'failed';
export type Domain = {
	id: string;
	hostname: string;
	service_id: string;
	service_name: string;
	status: DomainStatus;
	/** The built-in subdomain: always there, cannot be removed. */
	managed: boolean;
	/** The record to create at the DNS provider while `pending_dns`. */
	dns: { type: 'CNAME' | 'A'; name: string; value: string } | null;
	created_at: string;
};

export type LogLine = {
	id: string;
	at: string;
	stream: 'stdout' | 'stderr' | 'build';
	message: string;
};

export const computeKeys = {
	services: (environmentId: string) => ['environment', environmentId, 'services'] as const,
	deployments: (environmentId: string) => ['environment', environmentId, 'deployments'] as const,
	domains: (environmentId: string) => ['environment', environmentId, 'domains'] as const,
	logs: (serviceId: string, search: string) => ['service', serviceId, 'logs', search] as const
};

const CHANGING: ReadonlySet<string> = new Set(['deploying', 'queued', 'building']);
const LIVE_MS = 4_000;

export const servicesQuery = (environmentId: string) =>
	queryOptions({
		queryKey: computeKeys.services(environmentId),
		queryFn: async () =>
			(await preview.get<{ data: Service[] }>(`/v1/environments/${environmentId}/services`)).data,
		// Polls only while something is being deployed and the tab is visible.
		refetchInterval: (query): number | false =>
			documentVisible() && (query.state.data ?? []).some((s) => CHANGING.has(s.status))
				? LIVE_MS
				: false,
		refetchIntervalInBackground: false
	});

export const deploymentsQuery = (environmentId: string) =>
	infiniteQueryOptions({
		queryKey: computeKeys.deployments(environmentId),
		queryFn: ({ pageParam }) =>
			preview.get<Page<Deployment>>(`/v1/environments/${environmentId}/deployments`, {
				limit: 30,
				cursor: pageParam
			}),
		initialPageParam: '',
		getNextPageParam: (last) => last.next_cursor ?? undefined,
		refetchInterval: (query): number | false =>
			documentVisible() &&
			(query.state.data?.pages[0]?.data ?? []).some((d) => CHANGING.has(d.status))
				? LIVE_MS
				: false,
		refetchIntervalInBackground: false
	});

export const domainsQuery = (environmentId: string) =>
	queryOptions({
		queryKey: computeKeys.domains(environmentId),
		queryFn: async () =>
			(await preview.get<{ data: Domain[] }>(`/v1/environments/${environmentId}/domains`)).data
	});

export const logsQuery = (serviceId: string, search: string) =>
	queryOptions({
		queryKey: computeKeys.logs(serviceId, search),
		queryFn: async () =>
			(
				await preview.get<{ data: LogLine[] }>(`/v1/services/${serviceId}/logs`, {
					limit: 200,
					query: search
				})
			).data,
		staleTime: 5_000
	});

export function rollback(serviceId: string, deploymentId: string): Promise<Deployment> {
	return preview.post(`/v1/services/${serviceId}/rollback`, { deployment_id: deploymentId });
}

export function restartService(serviceId: string): Promise<Service> {
	return preview.post(`/v1/services/${serviceId}/restart`);
}

export function addDomain(environmentId: string, hostname: string, serviceId: string) {
	return preview.post<Domain>(`/v1/environments/${environmentId}/domains`, {
		hostname,
		service_id: serviceId
	});
}

export function removeDomain(domainId: string): Promise<void> {
	return preview.delete(`/v1/domains/${domainId}`);
}

/** Same rule the API applies: a DNS hostname with at least one dot. */
export const HOSTNAME = /^(?=.{4,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;
