import { loadErrorCopy, toApiError } from '#lib/api/errors.js';
import { queryClient } from '#lib/api/query-client.js';
import { metaQuery } from '#lib/features/workspace/api.js';
import { redirect } from '@sveltejs/kit';
import type { LayoutLoad } from './$types';

// Pure SPA: no server rendering, no prerendering. adapter-static writes the fallback shell.
export const ssr = false;
export const prerender = false;
export const trailingSlash = 'never';

export const load: LayoutLoad = async ({ url }) => {
	// The development mock (if any) is installed earlier, in src/hooks.client.ts.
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
