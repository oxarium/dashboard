import { resolve } from '$app/paths';
import type { Path, ResolvedPathname } from '$app/types';

type DbTab = 'tables' | 'sql' | 'backups' | 'settings';

/** Typed URL builders. Every in-app link goes through these (base path aware). */
export const to = {
	home: () => resolve(''),
	login: () => resolve('/login'),
	loginMfa: () => resolve('/login/mfa'),
	setup: () => resolve('/setup'),
	invite: (token: string) => resolve('/invite/[token]', { token }),
	account: () => resolve('/(app)/account'),
	security: () => resolve('/(app)/account/security'),
	sessions: () => resolve('/(app)/account/sessions'),
	workspaces: () => resolve('/(app)/workspaces'),
	newWorkspace: () => resolve('/(app)/workspaces/new'),
	workspace: (ws: string) => resolve('/(app)/w/[ws]', { ws }),
	projects: (ws: string) => resolve('/(app)/w/[ws]/projects', { ws }),
	apps: (ws: string) => resolve('/(app)/w/[ws]/apps', { ws }),
	app: (ws: string, app: string) => resolve('/(app)/w/[ws]/apps/[app]', { ws, app }),
	appsCompose: (ws: string) => resolve('/(app)/w/[ws]/apps/compose', { ws }),
	appsDatabase: (ws: string) => resolve('/(app)/w/[ws]/apps/database', { ws }),
	members: (ws: string) => resolve('/(app)/w/[ws]/members', { ws }),
	tokens: (ws: string) => resolve('/(app)/w/[ws]/tokens', { ws }),
	approvals: (ws: string) => resolve('/(app)/w/[ws]/approvals', { ws }),
	alerts: (ws: string, tab?: string) =>
		resolve('/(app)/w/[ws]/alerts/[[tab=tab]]', { ws, ...(tab ? { tab } : {}) }),
	audit: (ws: string) => resolve('/(app)/w/[ws]/audit', { ws }),
	workspaceSettings: (ws: string) => resolve('/(app)/w/[ws]/settings', { ws }),
	workspaceAuth: (ws: string) => resolve('/(app)/w/[ws]/sign-in', { ws }),
	workspacePeople: (ws: string) => resolve('/(app)/w/[ws]/users', { ws }),
	workspacePerson: (ws: string, person: string) =>
		resolve('/(app)/w/[ws]/users/[person]', { ws, person }),
	workspaceBilling: (ws: string) => resolve('/(app)/w/[ws]/billing', { ws }),
	workspacePlan: (ws: string) => resolve('/(app)/w/[ws]/plan', { ws }),
	workspaceUsage: (ws: string) => resolve('/(app)/w/[ws]/usage', { ws }),
	integrations: (ws: string) => resolve('/(app)/w/[ws]/integrations', { ws }),
	ledgers: (ws: string) => resolve('/(app)/w/[ws]/ledgers', { ws }),
	ledger: (ws: string, ledger: string) => resolve('/(app)/w/[ws]/ledgers/[ledger]', { ws, ledger }),
	project: (ws: string, project: string) => resolve('/(app)/w/[ws]/p/[project]', { ws, project }),
	projectSettings: (ws: string, project: string) =>
		resolve('/(app)/w/[ws]/p/[project]/settings', { ws, project }),
	projectAuth: (ws: string, project: string, tab?: string) =>
		resolve('/(app)/w/[ws]/p/[project]/auth/[[tab=tab]]', { ws, project, ...(tab ? { tab } : {}) }),
	projectUser: (ws: string, project: string, user: string) =>
		resolve('/(app)/w/[ws]/p/[project]/auth/users/[user]', { ws, project, user }),
	projectBilling: (ws: string, project: string, tab?: string) =>
		resolve('/(app)/w/[ws]/p/[project]/billing/[[tab=tab]]', {
			ws,
			project,
			...(tab ? { tab } : {})
		}),
	projectAnalytics: (ws: string, project: string, tab?: string) =>
		resolve('/(app)/w/[ws]/p/[project]/analytics/[[tab=tab]]', {
			ws,
			project,
			...(tab ? { tab } : {})
		}),
	projectBackups: (ws: string, project: string) =>
		resolve('/(app)/w/[ws]/p/[project]/backups', { ws, project }),
	projectImports: (ws: string, project: string) =>
		resolve('/(app)/w/[ws]/p/[project]/imports', { ws, project }),
	projectImport: (ws: string, project: string, id: string) =>
		resolve('/(app)/w/[ws]/p/[project]/imports/[import]', { ws, project, import: id }),
	compute: (ws: string, project: string, env: string, tab?: string) =>
		resolve('/(app)/w/[ws]/p/[project]/env/[env]/compute/[[tab=tab]]', {
			ws,
			project,
			env,
			...(tab ? { tab } : {})
		}),
	sandbox: (ws: string, project: string, env: string, sandbox: string) =>
		resolve('/(app)/w/[ws]/p/[project]/env/[env]/compute/sandboxes/[sandbox]', {
			ws,
			project,
			env,
			sandbox
		}),
	addon: (ws: string, project: string, env: string, addon: string) =>
		resolve('/(app)/w/[ws]/p/[project]/env/[env]/compute/services/[addon]', {
			ws,
			project,
			env,
			addon
		}),
	addonBackups: (ws: string, project: string, env: string, addon: string) =>
		resolve('/(app)/w/[ws]/p/[project]/env/[env]/compute/services/[addon]/backups', {
			ws,
			project,
			env,
			addon
		}),
	webhooks: (ws: string, project: string, env: string) =>
		resolve('/(app)/w/[ws]/p/[project]/env/[env]/webhooks', { ws, project, env }),
	variables: (ws: string, project: string, env: string) =>
		resolve('/(app)/w/[ws]/p/[project]/env/[env]/variables', { ws, project, env }),
	database: (ws: string, project: string, env: string, tab?: DbTab) =>
		resolve('/(app)/w/[ws]/p/[project]/env/[env]/database/[[tab=dbtab]]', {
			ws,
			project,
			env,
			...(tab ? { tab } : {})
		}),
	workspaceDatabase: (ws: string, tab?: DbTab) =>
		resolve('/(app)/w/[ws]/database/[[tab=dbtab]]', { ws, ...(tab ? { tab } : {}) }),
	// Servers area (instance operators)
	servers: () => resolve('/(app)/servers'),
	nodes: () => resolve('/(app)/servers/nodes'),
	node: (node: string) => resolve('/(app)/servers/nodes/[node]', { node }),
	addServer: () => resolve('/(app)/servers/add'),
	workloads: () => resolve('/(app)/servers/workloads'),
	workload: (workload: string) => resolve('/(app)/servers/workloads/[workload]', { workload }),
	adminDatabases: () => resolve('/(app)/servers/databases'),
	adminDatabase: (database: string) => resolve('/(app)/servers/databases/[database]', { database }),
	operators: () => resolve('/(app)/servers/operators'),
	serversGithub: () => resolve('/(app)/servers/github'),
	serversStatus: () => resolve('/(app)/servers/status'),
	serversAudit: () => resolve('/(app)/servers/audit'),
	serversInstallation: () => resolve('/(app)/servers/installation'),
	serversAnalytics: () => resolve('/(app)/servers/analytics'),
	// Admin console (operators): customers, money and compute across all workspaces
	admin: () => resolve('/(app)/admin'),
	adminWorkspaces: () => resolve('/(app)/admin/workspaces'),
	adminWorkspace: (workspace: string) =>
		resolve('/(app)/admin/workspaces/[workspace]', { workspace }),
	adminSubscriptions: () => resolve('/(app)/admin/subscriptions'),
	adminApprovals: () => resolve('/(app)/admin/approvals'),
	adminPayments: () => resolve('/(app)/admin/payments'),
	adminPayment: (payment: string) => resolve('/(app)/admin/payments/[payment]', { payment }),
	adminInvoices: () => resolve('/(app)/admin/invoices'),
	adminPlans: () => resolve('/(app)/admin/plans'),
	adminProjects: () => resolve('/(app)/admin/projects'),
	adminProject: (project: string) => resolve('/(app)/admin/projects/[project]', { project }),
	adminUsers: () => resolve('/(app)/admin/users'),
	adminUser: (account: string) => resolve('/(app)/admin/users/[account]', { account }),
	adminCompute: () => resolve('/(app)/admin/compute')
};

// `resolve` takes a union of per-route argument tuples; with this many routes TypeScript can no
// longer match a `Path` union against it, so the pathname form is called through its plain shape.
const resolvePathname = resolve as unknown as (path: Path) => ResolvedPathname;

/** For already validated root-relative paths (see `safeNext`). */
export function resolvePath(path: string): ResolvedPathname {
	return resolvePathname(path.replace(/^\/+/, '') as Path);
}

/** Appends a query string to a resolved path (keeps the branded type for navigation). */
export function withQuery(path: ResolvedPathname, query: Record<string, string>): ResolvedPathname {
	const search = new URLSearchParams(query).toString();
	return (search ? `${path}?${search}` : path) as ResolvedPathname;
}
