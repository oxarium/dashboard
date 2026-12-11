import { queryClient } from '#lib/api/query-client.js';
import { meQuery } from '#lib/features/workspace/api.js';
import { to } from '#lib/routes.js';
import { redirect } from '@sveltejs/kit';
import type { PageLoad } from './$types';

const LAST_WORKSPACE = 'last-workspace';

export const load: PageLoad = async () => {
	const me = await queryClient.ensureQueryData(meQuery());
	let preferred: string | null = null;
	try {
		// Only the slug of the last opened workspace (UI preference, not sensitive).
		preferred = localStorage.getItem(LAST_WORKSPACE);
	} catch {
		preferred = null;
	}
	const target = me.workspaces.find((w) => w.slug === preferred) ?? me.workspaces[0];
	if (target) redirect(307, to.workspace(target.slug));
};
