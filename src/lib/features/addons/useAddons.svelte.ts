import { queryClient } from '#lib/api/query-client.js';
import { computeKeys } from '#lib/features/compute/api.js';
import { createQuery } from '@tanstack/svelte-query';
import { addonsQuery } from './api';

/**
 * The add-ons of an environment. While one starts or changes they are asked about by themselves, and
 * when that is over its services are too: one that never ran is not asked about otherwise.
 */
export function useAddons(environmentId: () => string) {
	const addons = createQuery(() => addonsQuery(environmentId()));
	let known: { environmentId: string; runs: string } | undefined;
	$effect(() => {
		if (!addons.data) return;
		const now = {
			environmentId: environmentId(),
			runs: addons.data
				.map(({ id, deployment_id, latest_deployment }) =>
					[id, deployment_id, latest_deployment?.status].join()
				)
				.join(' ')
		};
		if (known?.environmentId === now.environmentId && known.runs !== now.runs)
			void queryClient.invalidateQueries({ queryKey: computeKeys.services(now.environmentId) });
		known = now;
	});
	return addons;
}
