import { queryClient } from '#lib/api/query-client.js';
import { projectDatabasesQuery } from '#lib/features/databases/api.js';
import { environmentsQuery } from '#lib/features/environments/api.js';
import { metaQuery } from '#lib/features/workspace/api.js';
import { error } from '@sveltejs/kit';
import type { PageLoad } from './$types';

export const load: PageLoad = async ({ params, parent }) => {
	const { projectId } = await parent();
	const [meta, environments] = await Promise.all([
		queryClient.ensureQueryData(metaQuery()),
		queryClient.ensureQueryData(environmentsQuery(projectId))
	]);
	const environment = environments.find((e) => e.name === params.env);
	if (!environment) error(404, 'not_found');
	// A server without the feature gets the "not on this server yet" page, like the other pillars.
	if (meta.features.includes('databases'))
		void queryClient.prefetchQuery(projectDatabasesQuery(projectId));
	return { environmentId: environment.id };
};
