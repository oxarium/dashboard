// `GET /v1/projects/{id}/summary`: what the project Overview shows, in one request. The released
// contract answers `null` for auth, billing and analytics (iterations 5 to 7); the Overview asks
// those pillars itself where the mock offers them.
import type { components } from '#lib/api/schema.js';
import type { ProjectSummary } from '#lib/api/types.js';
import { computeOf } from './compute';
import { approvalView, fail, json, projectById, type Handler } from './context';
import type { MockDb } from './db';
import { disksView } from './disks';
import { pillarsOf, workspaceAuthOf } from './pillars';

type Summary = ProjectSummary;
type SummaryDeployment = components['schemas']['ProjectSummaryDeployment'];
type Deployment = ReturnType<typeof computeOf>['deployments'][number];

/** The mock's switches (see `/v1/meta`): a part turned off answers `null` or an empty list. */
const off = (key: string) =>
	typeof sessionStorage !== 'undefined' && sessionStorage.getItem(key) === '0';

const deploymentView = (d: Deployment): SummaryDeployment => ({
	id: d.id,
	number: d.number,
	status: d.status,
	status_message: d.status_message,
	created_at: d.created_at,
	git_sha: d.git?.sha ?? null,
	git_message: d.git?.message ?? null
});

function computeSummary(db: MockDb, projectId: string, environmentId: string): Summary['compute'] {
	const project = db.projects.find((p) => p.id === projectId)!;
	const state = computeOf(db, project);
	const runtimes = state.runtimes.filter((r) => r.environment_id === environmentId);
	const count = (...statuses: string[]) =>
		runtimes.filter((r) => statuses.includes(r.status)).length;
	// Newest first, like the deployments list.
	const deployments = state.deployments.filter((d) => d.environment_id === environmentId);
	const active = deployments.find((d) => d.status === 'ready');
	const newest = deployments[0];
	const web = runtimes.find((r) => r.kind === 'web' && r.url) ?? runtimes.find((r) => r.url);
	return {
		services: runtimes.length,
		running: count('running', 'scheduled', 'starting'),
		sleeping: count('sleeping'),
		failed: count('failed', 'degraded'),
		active_deployment: active ? deploymentView(active) : null,
		latest_deployment: newest && newest.id !== active?.id ? deploymentView(newest) : null,
		url: web?.url ?? null,
		disks: db.apps?.[projectId]?.volumes.length ?? disksView(state, environmentId, true).length
	};
}

export const summaryRoutes: [method: string, pattern: string, handler: Handler][] = [
	[
		'GET',
		'/v1/projects/:project/summary',
		(ctx) => {
			const { db } = ctx;
			const project = projectById(ctx, ctx.params.project ?? '');
			const environments = db.environments.filter((e) => e.project_id === project.id);
			const asked = ctx.url.searchParams.get('environment_id');
			const env = asked
				? environments.find((e) => e.id === asked)
				: environments.find((e) => e.kind === 'production');
			if (!env) return fail(404, 'not_found');

			const databases: Summary['databases'] = off('oxarium-mock-databases')
				? []
				: db.databases
						.filter((d) => d.kind === 'project' && d.project_id === project.id)
						.map((d) => ({
							id: d.id,
							environment_id: d.environment_id,
							status: d.status,
							status_message: d.status_message,
							tier: d.tier,
							size_bytes: d.size_bytes,
							quota_bytes: d.quota_bytes
						}));
			const newest = db.audit.find((e) => e.project_id === project.id);
			const body: Summary = {
				project_id: project.id,
				environment_id: env.id,
				database: databases.find((d) => d.environment_id === env.id) ?? null,
				databases,
				compute: off('oxarium-mock-pillars') ? null : computeSummary(db, project.id, env.id),
				// Draft: the counts while the workspace has sign-in on.
				auth: workspaceAuthOf(db, project.workspace_id).enabled
					? {
							enabled: true,
							login_url: null,
							users: pillarsOf(db, project).users.length,
							new_users_7d: 0,
							sign_ins_24h: 0
						}
					: null,
				billing: null,
				analytics: null,
				approvals: {
					pending: db.approvals.filter(
						(a) => a.resource.project_id === project.id && approvalView(a).status === 'pending'
					).length
				},
				last_activity: newest
					? { at: newest.occurred_at, action: newest.action, actor: newest.actor }
					: null
			};
			return json(200, body);
		}
	]
];
