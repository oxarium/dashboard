import { queryClient } from '#lib/api/query-client.js';
import { createInfiniteQuery } from '@tanstack/svelte-query';
import { computeKeys, deploymentsQuery, IN_FLIGHT } from './api';

/**
 * The deployments of an environment. While one is on its way they are asked about by themselves, and
 * when that is over its services are too: they have changed.
 */
export function useDeployments(environmentId: () => string) {
	const deployments = createInfiniteQuery(() => deploymentsQuery(environmentId()));
	let moving = false;
	$effect(() => {
		const now = (deployments.data?.pages ?? []).some((page) =>
			page.data.some((one) => IN_FLIGHT.has(one.status))
		);
		if (moving && !now)
			void queryClient.invalidateQueries({ queryKey: computeKeys.services(environmentId()) });
		moving = now;
	});
	return deployments;
}
