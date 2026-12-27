import { deploymentsQuery } from '#lib/features/compute/api.js';
import { lacking, newestNeeds } from '#lib/features/compute/needs.js';
import { variablesQuery } from '#lib/features/variables/api.js';
import { createInfiniteQuery, createQuery } from '@tanstack/svelte-query';

/**
 * What the project's code works with and no variable of the environment leads to: Redis, MySQL or
 * MongoDB. Asked only for somebody who may add it.
 */
export function useWanted(of: () => { environmentId: string; may: boolean }) {
	const deployments = createInfiniteQuery(() => ({
		...deploymentsQuery(of().environmentId),
		enabled: of().may
	}));
	const needs = $derived(newestNeeds(deployments.data?.pages[0]?.data ?? []));
	const asked = $derived(of().may && needs !== null && needs.addons.length > 0);
	const variables = createQuery(() => ({
		...variablesQuery(of().environmentId),
		enabled: asked
	}));
	return {
		get list() {
			return asked && variables.data ? lacking(needs, variables.data).addons : [];
		}
	};
}
