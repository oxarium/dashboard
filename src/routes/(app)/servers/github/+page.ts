import { queryClient } from '#lib/api/query-client.js';
import { metaQuery } from '#lib/features/workspace/api.js';
import { error } from '@sveltejs/kit';
import type { PageLoad } from './$types';

// Only on servers that deploy from GitHub; elsewhere the page does not exist.
export const load: PageLoad = async ({ parent }) => {
	await parent();
	const meta = await queryClient.ensureQueryData(metaQuery());
	if (!(meta.features as string[]).includes('github')) error(404, 'not_found');
};
