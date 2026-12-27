import type { Approval } from '#lib/api/types.js';
import { to } from '#lib/routes.js';
import type { ResolvedPathname } from '$app/types';

/**
 * Where the thing an approval is about can be looked at. None for what belongs to the whole
 * workspace: the balance of a shared ledger, a shared payment provider.
 */
export function approvalPlace(approval: Approval, workspace: string): ResolvedPathname | null {
	const { project_id: project, environment_name: env } = approval.resource;
	if (!project) return null;
	switch (approval.action.split('.')[0]) {
		case 'database':
			return to.database(workspace, project, env);
		case 'deployment':
			return to.compute(workspace, project, env, 'deployments');
		case 'service':
			return to.compute(workspace, project, env);
		case 'user':
			return to.projectAuth(workspace, project);
		case 'billing':
		case 'ledger':
			return to.projectBilling(workspace, project);
		case 'data_api':
			return to.database(workspace, project, env, 'settings');
		case 'migration':
			return to.projectImports(workspace, project);
		default:
			return to.variables(workspace, project, env);
	}
}
