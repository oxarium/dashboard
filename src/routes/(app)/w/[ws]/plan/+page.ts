import { queryClient } from '#lib/api/query-client.js';
import { metaQuery } from '#lib/features/workspace/api.js';
import { error } from '@sveltejs/kit';
import type { PageLoad } from './$types';

// Plans and what a workspace pays for them are the hosted cloud's: a self-hosted install has
// none (the API answers 404 there too).
export const load: PageLoad = async ({ parent }) => {
	await parent();
	const meta = await queryClient.ensureQueryData(metaQuery());
	if (meta.edition !== 'cloud') error(404, 'not_found');
};
