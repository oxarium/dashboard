import type { Role } from '#lib/api/types.js';
import { m } from '#lib/paraglide/messages.js';
import { to } from '#lib/routes.js';
import type { ResolvedPathname } from '$app/types';
import type { Feature, Shell } from './context.svelte';
import type { NavIconName } from './nav-icons';

/** A page of an area: one line in the second column. */
export type NavPage = { id: string; label: string; href: ResolvedPathname };

/** Pages that belong together. Only the configuration group carries a label. */
export type NavGroup = { label?: string; pages: NavPage[] };

/** An area: one icon in the rail. */
export type NavItem = {
	id: string;
	label: string;
	href: ResolvedPathname;
	icon: NavIconName;
	/** Exact match only (overview), otherwise prefix match. */
	exact?: boolean;
	badge?: 'approvals';
	/** Starts a new visual group (a line above it). */
	divider?: boolean;
	/** `G` then this key goes here. Unique within one rail. */
	key?: string;
	/** The area's pages, shown in the second column. Absent: the area is one page. */
	pages?: NavGroup[];
	/** Name of the pages' navigation when the area's label is not enough. */
	pagesLabel?: string;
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
	key: string;
};

const WORKSPACE_NAV: Definition[] = [
	{
		id: 'overview',
		label: m.nav_overview,
		href: to.workspace,
		icon: 'house',
		exact: true,
		key: 'o'
	},
	{
		id: 'projects',
		key: 'p',
		label: m.nav_projects,
		href: to.projects,
		icon: 'boxes',
		feature: 'projects'
	},
	{
		id: 'workspace-database',
		key: 'd',
		label: m.nav_workspace_database,
		href: to.workspaceDatabase,
		icon: 'database',
		feature: 'databases'
	},
	{
		id: 'workspace-auth',
		key: 'a',
		label: m.nav_signin,
		href: to.workspaceAuth,
		icon: 'fingerprint-pattern',
		feature: 'auth'
	},
	{
		id: 'workspace-billing',
		key: 'b',
		label: m.nav_billing,
		href: to.workspaceBilling,
		icon: 'wallet',
		feature: 'billing'
	},
	{
		id: 'ledgers',
		label: m.nav_ledgers,
		href: to.ledgers,
		icon: 'coins',
		feature: 'ledger',
		key: 'l'
	},
	{
		id: 'approvals',
		key: 'r',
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
		key: 'h',
		label: m.nav_audit,
		href: to.audit,
		icon: 'activity',
		feature: 'audit',
		role: 'admin'
	},
	{
		id: 'members',
		key: 'm',
		label: m.nav_members,
		href: to.members,
		icon: 'users',
		feature: 'members',
		divider: true
	},
	{
		id: 'tokens',
		key: 't',
		label: m.nav_tokens,
		href: to.tokens,
		icon: 'key-round',
		feature: 'tokens',
		role: 'admin'
	},
	{
		id: 'workspace-plan',
		key: 'u',
		label: m.nav_plan,
		href: to.workspacePlan,
		icon: 'chart-no-axes-column'
	},
	{
		id: 'settings',
		label: m.nav_settings,
		href: to.workspaceSettings,
		icon: 'settings',
		key: 's'
	}
];

function pick(item: Definition, href: ResolvedPathname): NavItem {
	return {
		id: item.id,
		label: item.label(),
		href,
		icon: item.icon,
		key: item.key,
		...(item.exact ? { exact: true } : {}),
		...(item.badge ? { badge: item.badge } : {}),
		...(item.divider ? { divider: true } : {})
	};
}

/** The pages of a database: the same five for an environment's and for the Workspace DB. */
function databasePages(
	href: (tab?: 'tables' | 'sql' | 'backups' | 'settings') => ResolvedPathname
): NavGroup[] {
	return [
		{
			pages: [
				{ id: 'db-overview', label: m.nav_overview(), href: href() },
				{ id: 'db-tables', label: m.db_tab_tables(), href: href('tables') },
				{ id: 'db-sql', label: m.db_tab_sql(), href: href('sql') },
				{ id: 'db-backups', label: m.db_tab_backups(), href: href('backups') }
			]
		},
		{
			label: m.nav_group_configuration(),
			pages: [{ id: 'db-settings', label: m.nav_settings(), href: href('settings') }]
		}
	];
}

/** Workspace sections the current user may see, given server features and their role. */
export function workspaceNav(shell: Shell): NavItem[] {
	const ws = shell.workspace;
	if (!ws) return [];
	return WORKSPACE_NAV.filter(
		(item) => (!item.feature || shell.has(item.feature)) && (!item.role || shell.can(item.role))
	).map((item) => ({
		...pick(item, item.href(ws.slug)),
		...(item.id === 'workspace-database'
			? {
					pages: databasePages((tab) => to.workspaceDatabase(ws.slug, tab)),
					pagesLabel: m.db_tabs_label()
				}
			: {})
	}));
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
	const compute = (tab?: string) => to.compute(ws.slug, project.id, env!, tab);
	const auth = (tab?: string) => to.projectAuth(ws.slug, project.id, tab);
	const billing = (tab?: string) => to.projectBilling(ws.slug, project.id, tab);
	const items: NavItem[] = [
		{
			id: 'project-overview',
			label: m.nav_overview(),
			href: overview,
			icon: 'house',
			exact: true,
			key: 'o'
		},
		{
			id: 'compute',
			label: m.nav_compute(),
			href: env ? compute() : overview,
			icon: 'cpu',
			divider: true,
			key: 'c',
			...(env && shell.has('compute')
				? {
						pages: [
							{
								pages: [
									{ id: 'compute-services', label: m.compute_tab_services(), href: compute() },
									{
										id: 'compute-deployments',
										label: m.compute_tab_deployments(),
										href: compute('deployments')
									},
									{
										id: 'compute-domains',
										label: m.compute_tab_domains(),
										href: compute('domains')
									},
									{ id: 'compute-logs', label: m.compute_tab_logs(), href: compute('logs') }
								]
							}
						]
					}
				: {})
		},
		{
			id: 'database',
			label: m.nav_database(),
			href: env ? to.database(ws.slug, project.id, env) : overview,
			icon: 'database',
			key: 'd',
			...(env && shell.has('databases')
				? {
						pages: databasePages((tab) => to.database(ws.slug, project.id, env, tab)),
						pagesLabel: m.db_tabs_label()
					}
				: {})
		},
		{
			id: 'auth',
			label: m.nav_auth(),
			href: auth(),
			icon: 'fingerprint-pattern',
			key: 'a',
			...(shell.has('auth')
				? {
						pages: [
							{ pages: [{ id: 'auth-users', label: m.enduser_tab_users(), href: auth() }] },
							{
								label: m.nav_group_configuration(),
								pages: [
									{ id: 'auth-sign-in', label: m.enduser_tab_signin(), href: auth('sign-in') },
									{
										id: 'auth-attributes',
										label: m.enduser_tab_attributes(),
										href: auth('attributes')
									},
									{ id: 'auth-webhooks', label: m.webhook_tab(), href: auth('webhooks') }
								]
							}
						]
					}
				: {})
		},
		{
			id: 'billing',
			label: m.nav_billing(),
			href: billing(),
			icon: 'wallet',
			key: 'b',
			...(shell.has('billing')
				? {
						pages: [
							{
								pages: [
									{ id: 'billing-overview', label: m.billing_tab_overview(), href: billing() },
									{
										id: 'billing-payments',
										label: m.billing_tab_payments(),
										href: billing('payments')
									},
									{
										id: 'billing-subscriptions',
										label: m.billing_tab_subscriptions(),
										href: billing('subscriptions')
									},
									{
										id: 'billing-products',
										label: m.billing_tab_products(),
										href: billing('products')
									}
								]
							},
							{
								label: m.nav_group_configuration(),
								pages: [
									{
										id: 'billing-webhooks',
										label: m.billing_tab_webhooks(),
										href: billing('webhooks')
									},
									{
										id: 'billing-provider',
										label: m.billing_tab_connection(),
										href: billing('provider')
									},
									{
										id: 'billing-settings',
										label: m.billing_tab_settings(),
										href: billing('settings')
									}
								]
							}
						]
					}
				: {})
		},
		{
			id: 'analytics',
			label: m.nav_analytics(),
			href: to.projectAnalytics(ws.slug, project.id),
			icon: 'chart-no-axes-column',
			key: 'n'
		}
	];
	if (shell.has('variables') && env)
		items.push({
			id: 'variables',
			label: m.nav_variables(),
			href: to.variables(ws.slug, project.id, env),
			icon: 'sliders-horizontal',
			divider: true,
			key: 'v'
		});
	items.push(
		{
			id: 'imports',
			label: m.nav_imports(),
			href: to.projectImports(ws.slug, project.id),
			icon: 'import',
			key: 'i',
			...(shell.has('variables') && env ? {} : { divider: true })
		},
		{
			id: 'project-settings',
			label: m.nav_settings(),
			href: to.projectSettings(ws.slug, project.id),
			icon: 'settings',
			key: 's'
		}
	);
	return items;
}

/** Entry point to the Servers area (instance operators on a server with the fleet). */
export function serversEntry(shell: Shell): NavItem | null {
	return shell.operator
		? { id: 'servers', label: m.nav_servers(), href: to.servers(), icon: 'server', key: 'f' }
		: null;
}

/** Sections of the Servers area, for the rail and the command palette. */
export function serversNav(shell: Pick<Shell, 'has'>): NavItem[] {
	return [
		{
			id: 'servers-overview',
			label: m.nav_overview(),
			href: to.servers(),
			icon: 'house',
			exact: true,
			key: 'o'
		},
		{ id: 'servers-nodes', label: m.nav_nodes(), href: to.nodes(), icon: 'server', key: 'n' },
		{
			id: 'servers-workloads',
			label: m.nav_workloads(),
			href: to.workloads(),
			icon: 'boxes',
			key: 'w'
		},
		...(shell.has('databases')
			? [
					{
						id: 'servers-databases',
						label: m.nav_databases(),
						href: to.adminDatabases(),
						icon: 'database' as const,
						key: 'd'
					}
				]
			: []),
		{
			id: 'servers-operators',
			label: m.nav_operators(),
			href: to.operators(),
			icon: 'users',
			key: 'p'
		},
		...(shell.has('github')
			? [
					{
						id: 'servers-github',
						label: 'GitHub',
						href: to.serversGithub(),
						icon: 'folder-git-2' as const,
						key: 'g'
					}
				]
			: []),
		{
			id: 'servers-audit',
			label: m.nav_audit(),
			href: to.serversAudit(),
			icon: 'activity',
			key: 'h'
		}
	];
}

export function accountNav(): NavItem[] {
	return [
		{
			id: 'account-profile',
			label: m.nav_profile(),
			href: to.account(),
			icon: 'user-round',
			exact: true,
			key: 'p'
		},
		{
			id: 'account-security',
			label: m.nav_security(),
			href: to.security(),
			icon: 'shield-check',
			exact: true,
			key: 's'
		},
		{
			id: 'account-sessions',
			label: m.nav_sessions(),
			href: to.sessions(),
			icon: 'monitor-smartphone',
			exact: true,
			key: 'e'
		}
	];
}

export function isActive(pathname: string, href: string, exact = false): boolean {
	if (exact) return pathname === href;
	return pathname === href || pathname.startsWith(`${href}/`);
}

/** Which rail the current place shows, and under which name. */
export type Rail = {
	label: string;
	/** Named in the breadcrumb when the place is not a workspace (servers, account). */
	place?: { label: string; href: ResolvedPathname };
	items: NavItem[];
	/** Kept at the bottom: the way out of the workspace into another area. */
	foot?: NavItem;
};

/**
 * The one navigation of where you are: inside a project its sections, otherwise the workspace,
 * the servers area or the account. One level at a time; the breadcrumb leads back up.
 */
export function railNav(shell: Shell, pathname: string): Rail | null {
	if (shell.project && shell.workspace)
		return { label: m.nav_project_label(), items: projectNav(shell) };
	if (shell.operator && isActive(pathname, to.servers()))
		return {
			label: m.nav_servers_label(),
			place: { label: m.nav_servers(), href: to.servers() },
			items: serversNav(shell)
		};
	if (isActive(pathname, to.account()))
		return {
			label: m.nav_account_label(),
			place: { label: m.nav_account(), href: to.account() },
			items: accountNav()
		};
	if (!shell.workspace) return null;
	const foot = serversEntry(shell);
	return { label: m.nav_workspace_label(), items: workspaceNav(shell), ...(foot ? { foot } : {}) };
}

/** The rail item the current page belongs to. */
export function activeItem(rail: Rail | null, pathname: string): NavItem | undefined {
	return rail?.items.find((item) => isActive(pathname, item.href, item.exact));
}

/** The page of an area the current URL is on: the deepest one whose address it starts with. */
export function activePage(item: NavItem, pathname: string): NavPage | undefined {
	let found: NavPage | undefined;
	for (const group of item.pages ?? [])
		for (const page of group.pages)
			if (isActive(pathname, page.href) && (!found || page.href.length > found.href.length))
				found = page;
	return found;
}

/** Where `G` then `key` leads from here. */
export function shortcutTarget(rail: Rail | null, key: string): ResolvedPathname | undefined {
	if (!rail) return undefined;
	return [...rail.items, ...(rail.foot ? [rail.foot] : [])].find((item) => item.key === key)?.href;
}
