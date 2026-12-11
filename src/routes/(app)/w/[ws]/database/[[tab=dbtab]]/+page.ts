import { queryClient } from '#lib/api/query-client.js';
import { metaQuery } from '#lib/features/workspace/api.js';
import { error } from '@sveltejs/kit';
import type { PageLoad } from './$types';

export const load: PageLoad = async ({ parent }) => {
	await parent();
	const meta = await queryClient.ensureQueryData(metaQuery());
	if (!meta.features.includes('databases')) error(404, 'not_found');
};
