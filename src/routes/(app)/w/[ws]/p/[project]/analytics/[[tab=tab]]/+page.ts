import { error } from '@sveltejs/kit';
import type { PageLoad } from './$types';

/** The analytics v2 sections after the overview (insights.md "Web analytics v2"). */
const TABS = new Set(['realtime', 'explore', 'funnels', 'retention', 'paths', 'sql']);

export const load: PageLoad = ({ params }) => {
	if (params.tab && !TABS.has(params.tab)) error(404, 'not_found');
};
