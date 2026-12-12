import { queryClient } from '#lib/api/query-client.js';
import { environmentsQuery } from '#lib/features/environments/api.js';
import { error } from '@sveltejs/kit';
import type { LayoutLoad } from './$types';

/** Every page below belongs to one environment of the project; an unknown name is a 404. */
export const load: LayoutLoad = async ({ params, parent }) => {
	const { projectId } = await parent();
	const environments = await queryClient.ensureQueryData(environmentsQuery(projectId));
	const environment = environments.find((e) => e.name === params.env);
	if (!environment) error(404, 'not_found');
	return { environmentId: environment.id };
};
