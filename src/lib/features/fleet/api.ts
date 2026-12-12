// Servers area (`/v1/admin/*`, operators only; anyone else gets 404).
import { api, unwrap } from '#lib/api/client.js';
import { addErrorCopy } from '#lib/api/errors.js';
import { m } from '#lib/paraglide/messages.js';
import { queryClient } from '#lib/api/query-client.js';
import { keys, type NodeFilters } from '#lib/api/keys.js';
import type {
	CreateSystemWorkloadRequest,
	FleetNode,
	JoinTokenCreated,
	Operation,
	Operator,
	Pool,
	SystemWorkload,
	UpdateSystemWorkloadRequest
} from '#lib/api/types.js';
import { queryOptions } from '@tanstack/svelte-query';
import { LIVE, live } from './live';

// What only the Servers area can answer with.
addErrorCopy({
	last_operator: m.error_last_operator,
	node_not_drained: m.error_node_not_drained
});

export const overviewQuery = () =>
	queryOptions({
		queryKey: keys.overview,
		queryFn: () => unwrap(api.GET('/v1/admin/overview')),
		...live(LIVE.overview)
	});

export const nodesQuery = (filters: NodeFilters = {}) =>
	queryOptions({
		queryKey: keys.nodes(filters),
		queryFn: async () =>
			(
				await unwrap(
					api.GET('/v1/admin/nodes', {
						params: {
							query: {
								...(filters.pool ? { pool: filters.pool } : {}),
								...(filters.health ? { health: filters.health } : {}),
								...(filters.includeRemoved ? { include_removed: true } : {})
							}
						}
					})
				)
			).data,
		...live(LIVE.nodes)
	});

export const nodeQuery = (nodeId: string) =>
	queryOptions({
		queryKey: keys.node(nodeId),
		queryFn: () =>
			unwrap(api.GET('/v1/admin/nodes/{node_id}', { params: { path: { node_id: nodeId } } })),
		...live(LIVE.node)
	});

export const joinTokensQuery = () =>
	queryOptions({
		queryKey: keys.joinTokens,
		queryFn: async () => (await unwrap(api.GET('/v1/admin/join-tokens'))).data
	});

export const workloadsQuery = () =>
	queryOptions({
		queryKey: keys.workloads,
		queryFn: async () => (await unwrap(api.GET('/v1/admin/workloads'))).data,
		...live(LIVE.workloads)
	});

export const workloadQuery = (workloadId: string) =>
	queryOptions({
		queryKey: keys.workload(workloadId),
		queryFn: () =>
			unwrap(
				api.GET('/v1/admin/workloads/{workload_id}', {
					params: { path: { workload_id: workloadId } }
				})
			),
		...live(LIVE.workloads)
	});

export const operatorsQuery = () =>
	queryOptions({
		queryKey: keys.operators,
		queryFn: async () => (await unwrap(api.GET('/v1/admin/operators'))).data
	});

/** After any change: everything in the Servers area is refetched once (active queries only). */
export function refreshFleet(): Promise<void> {
	return queryClient.invalidateQueries({ queryKey: keys.fleet });
}

// ------------------------------------------------------------------------------ nodes

const nodePath = (nodeId: string) => ({ params: { path: { node_id: nodeId } } });

export const cordonNode = (nodeId: string): Promise<FleetNode> =>
	unwrap(api.POST('/v1/admin/nodes/{node_id}/cordon', nodePath(nodeId)));

export const uncordonNode = (nodeId: string): Promise<FleetNode> =>
	unwrap(api.POST('/v1/admin/nodes/{node_id}/uncordon', nodePath(nodeId)));

export const drainNode = (nodeId: string): Promise<FleetNode> =>
	unwrap(api.POST('/v1/admin/nodes/{node_id}/drain', nodePath(nodeId)));

export async function removeNode(nodeId: string, confirmName: string): Promise<void> {
	await unwrap(
		api.DELETE('/v1/admin/nodes/{node_id}', {
			...nodePath(nodeId),
			body: { confirm_name: confirmName }
		})
	);
}

export const restartInstance = (instanceId: string): Promise<Operation> =>
	unwrap(
		api.POST('/v1/admin/instances/{instance_id}/restart', {
			params: { path: { instance_id: instanceId } }
		})
	);

// ------------------------------------------------------------------------- join tokens

export const createJoinToken = (pool: Pool, expiresInMinutes: number): Promise<JoinTokenCreated> =>
	unwrap(
		api.POST('/v1/admin/join-tokens', {
			body: { pool, expires_in_minutes: expiresInMinutes }
		})
	);

export async function revokeJoinToken(tokenId: string): Promise<void> {
	await unwrap(
		api.DELETE('/v1/admin/join-tokens/{join_token_id}', {
			params: { path: { join_token_id: tokenId } }
		})
	);
}

// --------------------------------------------------------------------------- workloads

export const createWorkload = (body: CreateSystemWorkloadRequest): Promise<SystemWorkload> =>
	unwrap(api.POST('/v1/admin/workloads', { body }));

export const updateWorkload = (
	workloadId: string,
	body: UpdateSystemWorkloadRequest
): Promise<SystemWorkload> =>
	unwrap(
		api.PATCH('/v1/admin/workloads/{workload_id}', {
			params: { path: { workload_id: workloadId } },
			body
		})
	);

export async function deleteWorkload(workloadId: string, confirmName: string): Promise<void> {
	await unwrap(
		api.DELETE('/v1/admin/workloads/{workload_id}', {
			params: { path: { workload_id: workloadId } },
			body: { confirm_name: confirmName }
		})
	);
}

// --------------------------------------------------------------------------- operators

export const grantOperator = (email: string): Promise<Operator> =>
	unwrap(api.POST('/v1/admin/operators', { body: { email } }));

export async function revokeOperator(accountId: string): Promise<void> {
	await unwrap(
		api.DELETE('/v1/admin/operators/{account_id}', {
			params: { path: { account_id: accountId } }
		})
	);
}
