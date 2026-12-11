import { hasCode } from '#lib/api/errors.js';
import { queryClient } from '#lib/api/query-client.js';
import { environmentsQuery } from '#lib/features/environments/api.js';
import { projectQuery } from '#lib/features/projects/api.js';
import { error } from '@sveltejs/kit';
import type { LayoutLoad } from './$types';

export const load: LayoutLoad = async ({ params, parent }) => {
	const { workspaceId } = await parent();
	try {
		const [project] = await Promise.all([
			queryClient.ensureQueryData(projectQuery(params.project)),
			queryClient.ensureQueryData(environmentsQuery(params.project))
		]);
		if (project.workspace_id !== workspaceId) error(404, 'not_found');
	} catch (thrown) {
		if (hasCode(thrown, 'not_found', 'bad_request', 'validation_failed')) error(404, 'not_found');
		throw thrown;
	}
	return { projectId: params.project };
};
