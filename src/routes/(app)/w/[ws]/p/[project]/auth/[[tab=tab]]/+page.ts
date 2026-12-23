import { queryClient } from '#lib/api/query-client.js';
import { environmentsQuery } from '#lib/features/environments/api.js';
import { to } from '#lib/routes.js';
import { error, redirect } from '@sveltejs/kit';
import type { PageLoad } from './$types';

const TABS = new Set(['sign-up', 'sign-in', 'attributes']);

export const load: PageLoad = async ({ params, parent }) => {
	// Webhooks moved to the project's settings, per environment: old links land there.
	if (params.tab === 'webhooks') {
		const { projectId } = await parent();
		const environments = await queryClient.ensureQueryData(environmentsQuery(projectId));
		const env = environments.find((e) => e.kind === 'production') ?? environments[0];
		if (env) redirect(307, to.webhooks(params.ws, params.project, env.name));
	}
	if (params.tab && !TABS.has(params.tab)) error(404, 'not_found');
};
