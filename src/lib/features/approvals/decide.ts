import { keys } from '#lib/api/keys.js';
import { queryClient } from '#lib/api/query-client.js';
import type { Approval } from '#lib/api/types.js';
import { dataApiKeys } from '#lib/features/data-api/api.js';
import { dbKeys } from '#lib/features/databases/keys.js';

/** After a decision: everything that showed the approval, or what it changed, asks again. */
export function refreshAfterDecision(workspaceId: string, approval: Approval): void {
	const r = approval.resource;
	void queryClient.invalidateQueries({ queryKey: keys.approvalsAll(workspaceId) });
	void queryClient.invalidateQueries({ queryKey: keys.summary(workspaceId) });
	if (r.project_id) {
		void queryClient.invalidateQueries({ queryKey: keys.projectSummaries(r.project_id) });
		void queryClient.invalidateQueries({ queryKey: keys.environments(r.project_id) });
	}
	if (r.environment_id)
		void queryClient.invalidateQueries({ queryKey: keys.variables(r.environment_id) });
	if ((approval.action as string) === 'data_api.update')
		void queryClient.invalidateQueries({ queryKey: dataApiKeys.all(r.project_id) });
	if (approval.action.startsWith('database.')) {
		if (r.project_id)
			void queryClient.invalidateQueries({ queryKey: dbKeys.projectDatabases(r.project_id) });
		if (r.database_id)
			void queryClient.invalidateQueries({ queryKey: dbKeys.database(r.database_id) });
	}
}
