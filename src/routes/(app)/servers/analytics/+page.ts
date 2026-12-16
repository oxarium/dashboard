import { queryClient } from '#lib/api/query-client.js';
import { metaQuery } from '#lib/features/workspace/api.js';
import { error } from '@sveltejs/kit';
import type { PageLoad } from './$types';

// Analytics shards are placed by the hosted cloud's operators only. Elsewhere the same 404 the API gives.
export const load: PageLoad = async ({ parent }) => {
	await parent();
	const meta = await queryClient.ensureQueryData(metaQuery());
	if (meta.edition !== 'cloud') error(404, 'not_found');
};
