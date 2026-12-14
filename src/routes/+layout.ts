import { loadErrorCopy, toApiError } from '#lib/api/errors.js';
import { queryClient } from '#lib/api/query-client.js';
import { environmentsQuery } from '#lib/features/environments/api.js';
import { projectQuery } from '#lib/features/projects/api.js';
import { meQuery, metaQuery } from '#lib/features/workspace/api.js';
import { redirect } from '@sveltejs/kit';
import type { LayoutLoad } from './$types';

// Pure SPA: no server rendering, no prerendering. adapter-static writes the fallback shell.
export const ssr = false;
export const prerender = false;
export const trailingSlash = 'never';

export const load: LayoutLoad = async ({ url, route, params }) => {
	// The development mock (if any) is installed earlier, in src/hooks.client.ts.
	// A signed-in screen asks next who you are, and a project screen which project and
	// environments (the layouts under `(app)`). Each layout can only ask once its code has
	// arrived, a round trip after the one before. Asking here sends every question at once, with
	// this one; the layouts then find the answers. A failure is theirs to handle, not ours.
	if (route.id?.startsWith('/(app)')) {
		void queryClient.prefetchQuery(meQuery());
		if (params.project) {
			void queryClient.prefetchQuery(projectQuery(params.project));
			void queryClient.prefetchQuery(environmentsQuery(params.project));
		}
	}
	let meta;
	try {
		meta = await queryClient.ensureQueryData(metaQuery());
	} catch (error) {
		await loadErrorCopy();
		return { apiError: toApiError(error).code };
	}

	const onSetup = url.pathname === '/setup';
	if (meta.setup_required && !onSetup) redirect(307, '/setup');
	if (!meta.setup_required && onSetup) redirect(307, '/login');
	return { apiError: null };
};
