import { error } from '@sveltejs/kit';
import type { PageLoad } from './$types';

const TABS = new Set(['services', 'deployments', 'domains', 'logs', 'terminal', 'sandboxes']);

export const load: PageLoad = ({ params }) => {
	if (params.tab && !TABS.has(params.tab)) error(404, 'not_found');
};
