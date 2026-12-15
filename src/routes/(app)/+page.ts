import { queryClient } from '#lib/api/query-client.js';
import { meQuery, metaQuery } from '#lib/features/workspace/api.js';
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
	const last = me.workspaces.find((w) => w.slug === preferred);
	if (last) redirect(307, to.workspace(last.slug));
	// On the cloud the start is the list of your workspaces, or making the first one.
	const meta = await queryClient.ensureQueryData(metaQuery());
	if (meta.edition === 'cloud')
		redirect(307, me.workspaces.length > 0 ? to.workspaces() : to.newWorkspace());
	if (me.workspaces[0]) redirect(307, to.workspace(me.workspaces[0].slug));
};
