import { queryClient } from '#lib/api/query-client.js';
import { meQuery, metaQuery } from '#lib/features/workspace/api.js';
import { error } from '@sveltejs/kit';
import type { LayoutLoad } from './$types';

// Operators only, and only on servers that have the fleet. Everyone else gets the same 404 the
// API gives them (`/v1/admin/*`), so the area's existence is not advertised.
export const load: LayoutLoad = async ({ parent }) => {
	await parent();
	const [meta, me] = await Promise.all([
		queryClient.ensureQueryData(metaQuery()),
		queryClient.ensureQueryData(meQuery())
	]);
	if (!me.account.operator || !meta.features.includes('fleet')) error(404, 'not_found');
};
