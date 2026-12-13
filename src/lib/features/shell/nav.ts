import type { Role } from '#lib/api/types.js';
import { m } from '#lib/paraglide/messages.js';
import { to } from '#lib/routes.js';
import type { ResolvedPathname } from '$app/types';
import type { Feature, Shell } from './context.svelte';
import type { NavIconName } from './nav-icons';

export type NavItem = {
	id: string;
	label: string;
	href: ResolvedPathname;
	icon: NavIconName;
	/** Exact match only (overview), otherwise prefix match. */
	exact?: boolean;
	badge?: 'approvals';
	/** Starts a new visual group (a little air above it). */
	divider?: boolean;
};

type Definition = {
	id: string;
	label: () => string;
	href: (ws: string) => ResolvedPathname;
	icon: NavItem['icon'];
	feature?: Feature;
	role?: Role;
	exact?: boolean;
	badge?: 'approvals';
	divider?: boolean;
};

const WORKSPACE_NAV: Definition[] = [
	{ id: 'overview', label: m.nav_overview, href: to.workspace, icon: 'house', exact: true },
	{
		id: 'projects',
		label: m.nav_projects,
		href: to.projects,
		icon: 'boxes',
		feature: 'projects'
	},
	{
		id: 'workspace-database',
		label: m.nav_workspace_database,
		href: to.workspaceDatabase,
		icon: 'database',
		feature: 'databases'
	},
	{
		id: 'workspace-auth',
		label: m.nav_signin,
		href: to.workspaceAuth,
		icon: 'fingerprint-pattern',
		feature: 'auth'
	},
	{
		id: 'workspace-billing',
		label: m.nav_billing,
		href: to.workspaceBilling,
		icon: 'wallet',
		feature: 'billing'
	},
	{ id: 'ledgers', label: m.nav_ledgers, href: to.ledgers, icon: 'coins', feature: 'ledger' },
	{
		id: 'approvals',
		label: m.nav_approvals,
		href: to.approvals,
		icon: 'shield-check',
		feature: 'approvals',
		role: 'admin',
		badge: 'approvals',
		divider: true
	},
	{
		id: 'audit',
		label: m.nav_audit,
		href: to.audit,
		icon: 'activity',
		feature: 'audit',
		role: 'admin'
	},
	{
		id: 'members',
		label: m.nav_members,
		href: to.members,
		icon: 'users',
		feature: 'members',
		divider: true
	},
	{
		id: 'tokens',
		label: m.nav_tokens,
		href: to.tokens,
		icon: 'key-round',
		feature: 'tokens',
		role: 'admin'
	},
	{
		id: 'workspace-plan',
		label: m.nav_plan,
		href: to.workspacePlan,
		icon: 'chart-no-axes-column'
	},
	{ id: 'settings', label: m.nav_settings, href: to.workspaceSettings, icon: 'settings' }
];

function pick(item: Definition, href: ResolvedPathname): NavItem {
	return {
		id: item.id,
		label: item.label(),
		href,
		icon: item.icon,
		...(item.exact ? { exact: true } : {}),
		...(item.badge ? { badge: item.badge } : {}),
		...(item.divider ? { divider: true } : {})
	};
}

/** Workspace sections the current user may see, given server features and their role. */
export function workspaceNav(shell: Shell): NavItem[] {
	const ws = shell.workspace;
	if (!ws) return [];
	return WORKSPACE_NAV.filter(
		(item) => (!item.feature || shell.has(item.feature)) && (!item.role || shell.can(item.role))
	).map((item) => pick(item, item.href(ws.slug)));
}

/**
 * The sections of a project: an overview, the five pillars, then its configuration. Compute,
 * database and variables belong to an environment and follow the one that is selected. A pillar
 * the server does not have yet stays in the list; its page says so.
 */
export function projectNav(shell: Shell): NavItem[] {
	const ws = shell.workspace;
	const project = shell.project;
	if (!ws || !project) return [];
	const env = shell.environment?.name;
	const overview = to.project(ws.slug, project.id);
	const items: NavItem[] = [
		{
			id: 'project-overview',
			label: m.nav_overview(),
			href: overview,
			icon: 'house',
			exact: true
		},
		{
			id: 'compute',
			label: m.nav_compute(),
			href: env ? to.compute(ws.slug, project.id, env) : overview,
			icon: 'cpu',
			divider: true
		},
		{
			id: 'database',
			label: m.nav_database(),
			href: env ? to.database(ws.slug, project.id, env) : overview,
			icon: 'database'
		},
		{
			id: 'auth',
			label: m.nav_auth(),
			href: to.projectAuth(ws.slug, project.id),
			icon: 'fingerprint-pattern'
		},
		{
			id: 'billing',
			label: m.nav_billing(),
			href: to.projectBilling(ws.slug, project.id),
			icon: 'wallet'
		},
		{
			id: 'analytics',
			label: m.nav_analytics(),
			href: to.projectAnalytics(ws.slug, project.id),
			icon: 'chart-no-axes-column'
		}
	];
	if (shell.has('variables') && env)
		items.push({
			id: 'variables',
			label: m.nav_variables(),
			href: to.variables(ws.slug, project.id, env),
			icon: 'sliders-horizontal',
			divider: true
		});
	items.push(
		{
			id: 'imports',
			label: m.nav_imports(),
			href: to.projectImports(ws.slug, project.id),
			icon: 'import',
			...(shell.has('variables') && env ? {} : { divider: true })
		},
		{
			id: 'project-settings',
			label: m.nav_settings(),
			href: to.projectSettings(ws.slug, project.id),
			icon: 'settings'
		}
	);
	return items;
}

/** Entry point to the Servers area (instance operators on a server with the fleet). */
export function serversEntry(shell: Shell): NavItem | null {
	return shell.operator
		? { id: 'servers', label: m.nav_servers(), href: to.servers(), icon: 'server' }
		: null;
}

export type PlainNavItem = Pick<NavItem, 'id' | 'label' | 'href' | 'icon' | 'exact'>;

/** Sections of the Servers area, for the sidebar and the command palette. */
export function serversNav(shell: Pick<Shell, 'has'>): PlainNavItem[] {
	return [
		{
			id: 'servers-overview',
			label: m.nav_overview(),
			href: to.servers(),
			icon: 'house',
			exact: true
		},
		{ id: 'servers-nodes', label: m.nav_nodes(), href: to.nodes(), icon: 'server' },
		{ id: 'servers-workloads', label: m.nav_workloads(), href: to.workloads(), icon: 'boxes' },
		...(shell.has('databases')
			? [
					{
						id: 'servers-databases',
						label: m.nav_databases(),
						href: to.adminDatabases(),
						icon: 'database' as const
					}
				]
			: []),
		{ id: 'servers-operators', label: m.nav_operators(), href: to.operators(), icon: 'users' },
		...(shell.has('github')
			? [
					{
						id: 'servers-github',
						label: 'GitHub',
						href: to.serversGithub(),
						icon: 'folder-git-2' as const
					}
				]
			: []),
		{ id: 'servers-audit', label: m.nav_audit(), href: to.serversAudit(), icon: 'activity' }
	];
}

export function accountNav(): PlainNavItem[] {
	return [
		{
			id: 'account-profile',
			label: m.nav_profile(),
			href: to.account(),
			icon: 'user-round',
			exact: true
		},
		{
			id: 'account-security',
			label: m.nav_security(),
			href: to.security(),
			icon: 'shield-check',
			exact: true
		},
		{
			id: 'account-sessions',
			label: m.nav_sessions(),
			href: to.sessions(),
			icon: 'monitor-smartphone',
			exact: true
		}
	];
}

export function isActive(pathname: string, href: string, exact = false): boolean {
	if (exact) return pathname === href;
	return pathname === href || pathname.startsWith(`${href}/`);
}
