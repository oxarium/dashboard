import { to } from '#lib/routes.js';
import { redirect } from '@sveltejs/kit';
import type { PageLoad } from './$types';

// An environment has no page of its own: its sections are compute, database and variables.
// Old links to `/env/<name>` meant the variables.
export const load: PageLoad = ({ params }) => {
	redirect(307, to.variables(params.ws, params.project, params.env));
};
