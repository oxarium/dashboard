import { queryClient } from '#lib/api/query-client.js';
import { meQuery, summaryQuery } from '#lib/features/workspace/api.js';
import { error } from '@sveltejs/kit';
import type { LayoutLoad } from './$types';

export const load: LayoutLoad = async ({ params }) => {
	const me = await queryClient.ensureQueryData(meQuery());
	const workspace = me.workspaces.find((w) => w.slug === params.ws);
	if (!workspace) error(404, 'not_found');
	void queryClient.prefetchQuery(summaryQuery(workspace.id));
	return { workspaceId: workspace.id };
};
