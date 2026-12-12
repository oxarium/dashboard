import { error } from '@sveltejs/kit';
import type { PageLoad } from './$types';

const TABS = new Set(['payments', 'subscriptions', 'products', 'webhooks', 'provider', 'settings']);

export const load: PageLoad = ({ params }) => {
	if (params.tab && !TABS.has(params.tab)) error(404, 'not_found');
};
