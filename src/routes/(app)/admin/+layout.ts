import { queryClient } from '#lib/api/query-client.js';
import { meQuery, metaQuery } from '#lib/features/workspace/api.js';
import { error } from '@sveltejs/kit';
import type { LayoutLoad } from './$types';

// Operators of the hosted cloud only (`edition: cloud`): a self-hosted install has no admin
// console. Everyone else gets the same 404 the API gives them (`/v1/admin/*`), so the
// console's existence is not advertised.
export const load: LayoutLoad = async ({ parent }) => {
	await parent();
	const [meta, me] = await Promise.all([
		queryClient.ensureQueryData(metaQuery()),
		queryClient.ensureQueryData(meQuery())
	]);
	if (!me.account.operator || meta.edition !== 'cloud') error(404, 'not_found');
};
