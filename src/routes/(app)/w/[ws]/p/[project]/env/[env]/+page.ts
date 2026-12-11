import { queryClient } from '#lib/api/query-client.js';
import { environmentsQuery } from '#lib/features/environments/api.js';
import { variablesQuery } from '#lib/features/variables/api.js';
import { error } from '@sveltejs/kit';
import type { PageLoad } from './$types';

export const load: PageLoad = async ({ params, parent }) => {
	const { projectId } = await parent();
	const environments = await queryClient.ensureQueryData(environmentsQuery(projectId));
	const environment = environments.find((e) => e.name === params.env);
	if (!environment) error(404, 'not_found');
	void queryClient.prefetchQuery(variablesQuery(environment.id));
	return { environmentId: environment.id };
};
