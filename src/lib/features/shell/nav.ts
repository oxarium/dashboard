import type { Role } from '#lib/api/types.js';
import { m } from '#lib/paraglide/messages.js';
import { to } from '#lib/routes.js';
import type { ResolvedPathname } from '$app/types';
import type { Feature, Shell } from './context.svelte';

/** A section of an area: one tab in the page's row. */
export type NavPage = {
	id: string;
	label: string;
	href: ResolvedPathname;
	/** `G` then this key goes here. */
	key?: string;
};

/** An area: one line in the sidebar. */
export type NavItem = {
	id: string;
	label: string;
	href: ResolvedPathname;
	/** Exact match only (overview), otherwise prefix match. */
	exact?: boolean;
	badge?: 'approvals' | 'alerts';
	/** Starts a new visual group (a line above it). */
	divider?: boolean;
	/** `G` then this key goes here. Unique within one rail. */
	key?: string;
	/** The area's sections, shown as tabs. Absent: the area is one page. */
	pages?: NavPage[];
	/** Name of the sections' navigation when the area's label is not enough. */
	pagesLabel?: string;
};

type Definition = {
	id: string;
	label: () => string;
	href: (ws: string) => ResolvedPathname;
	feature?: Feature;
	role?: Role;
	exact?: boolean;
	badge?: 'approvals' | 'alerts';
	divider?: boolean;
	key: string;
};

const WORKSPACE_NAV: Definition[] = [
	{
		id: 'overview',
		label: m.nav_overview,
		href: to.workspace,
		exact: true,
		key: 'o'
	},
	{
		id: 'projects',
		key: 'p',
		label: m.nav_projects,
		href: to.projects,
		feature: 'projects'
	},
	{
		id: 'workspace-database',
		key: 'd',
		label: m.nav_workspace_database,
		href: to.workspaceDatabase,
		feature: 'databases'
	},
	{
		id: 'workspace-auth',
		key: 'a',
		label: m.nav_signin,
		href: to.workspaceAuth,
		feature: 'auth'
	},
	{
		id: 'workspace-billing',
		key: 'b',
		label: m.nav_billing,
		href: to.workspaceBilling,
		feature: 'billing'
	},
	{
		id: 'ledgers',
		label: m.nav_ledgers,
		href: to.ledgers,
		feature: 'ledger',
		key: 'l'
	},
	{
		id: 'approvals',
		key: 'r',
		label: m.nav_approvals,
		href: to.approvals,
		feature: 'approvals',
		role: 'admin',
		badge: 'approvals',
		divider: true
	},
	{
		id: 'alerts',
		key: 'e',
		label: m.nav_alerts,
		href: to.alerts,
		feature: 'alerts',
		badge: 'alerts'
	},
	{
		id: 'audit',
		key: 'h',
		label: m.nav_audit,
		href: to.audit,
		feature: 'audit',
		role: 'admin'
	},
	{
		id: 'members',
		key: 'm',
		label: m.nav_members,
		href: to.members,
		feature: 'members',
		divider: true
	},
	{
		id: 'tokens',
		key: 't',
		label: m.nav_tokens,
		href: to.tokens,
		feature: 'tokens',
		role: 'admin'
	},
	{
		id: 'workspace-plan',
		key: 'u',
		label: m.nav_plan,
		href: to.workspacePlan
	},
	{
		id: 'settings',
		label: m.nav_settings,
		href: to.workspaceSettings,
		key: 's'
	}
];

function pick(item: Definition, href: ResolvedPathname): NavItem {
	return {
		id: item.id,
		label: item.label(),
		href,
		key: item.key,
		...(item.exact ? { exact: true } : {}),
		...(item.badge ? { badge: item.badge } : {}),
		...(item.divider ? { divider: true } : {})
	};
}

/**
 * The sections of a database: the same four for an environment's and for the Workspace DB. Its
 * overview is the area itself (the name in the page's row leads there).
 */
function databasePages(
	href: (tab?: 'tables' | 'sql' | 'backups' | 'settings') => ResolvedPathname
): NavPage[] {
	return [
		{ id: 'db-tables', label: m.db_tab_tables(), href: href('tables') },
		{ id: 'db-sql', label: m.db_tab_sql(), href: href('sql') },
		{ id: 'db-backups', label: m.db_tab_backups(), href: href('backups') },
		{ id: 'db-settings', label: m.nav_settings(), href: href('settings') }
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
			: {}),
		...(item.id === 'alerts'
			? {
					pages: [
						{ id: 'alerts-fired', label: m.alert_tab_fired(), href: to.alerts(ws.slug) },
						{ id: 'alerts-rules', label: m.alert_tab_rules(), href: to.alerts(ws.slug, 'rules') },
						// Channels hold addresses and link codes: admins only.
						...(shell.can('admin')
							? [
									{
										id: 'alerts-channels',
										label: m.alert_tab_channels(),
										href: to.alerts(ws.slug, 'channels')
									}
								]
							: [])
					]
				}
			: {})
	}));
}

/**
 * A project: Today, the five pillars, then its settings (with the variables of the selected
 * environment and the imports as sections). Compute and database belong to an environment and
 * follow the one that is selected. A pillar the server does not have yet stays in the list; its
 * page says so.
 */
export function projectNav(shell: Shell): NavItem[] {
	const ws = shell.workspace;
	const project = shell.project;
	if (!ws || !project) return [];
	const env = shell.environment?.name;
	const today = to.project(ws.slug, project.id);
	const compute = (tab?: string) => to.compute(ws.slug, project.id, env!, tab);
	const auth = (tab?: string) => to.projectAuth(ws.slug, project.id, tab);
	const billing = (tab?: string) => to.projectBilling(ws.slug, project.id, tab);
	const settings = to.projectSettings(ws.slug, project.id);
	return [
		{ id: 'today', label: m.nav_today(), href: today, exact: true, key: 't' },
		{
			id: 'compute',
			label: m.nav_compute(),
			href: env ? compute() : today,
			key: 'c',
			...(env && shell.has('compute')
				? {
						pages: [
							{ id: 'compute-services', label: m.compute_tab_services(), href: compute() },
							{
								id: 'compute-deployments',
								label: m.compute_tab_deployments(),
								href: compute('deployments')
							},
							{ id: 'compute-domains', label: m.compute_tab_domains(), href: compute('domains') },
							{ id: 'compute-logs', label: m.compute_tab_logs(), href: compute('logs') }
						]
					}
				: {})
		},
		{
			id: 'database',
			label: m.nav_database(),
			href: env ? to.database(ws.slug, project.id, env) : today,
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
			key: 'a',
			...(shell.has('auth')
				? {
						pages: [
							{ id: 'auth-users', label: m.enduser_tab_users(), href: auth() },
							{ id: 'auth-sign-in', label: m.enduser_tab_signin(), href: auth('sign-in') },
							{
								id: 'auth-attributes',
								label: m.enduser_tab_attributes(),
								href: auth('attributes')
							},
							{ id: 'auth-webhooks', label: m.webhook_tab(), href: auth('webhooks') }
						]
					}
				: {})
		},
		{
			id: 'billing',
			label: m.nav_billing(),
			href: billing(),
			key: 'b',
			...(shell.has('billing')
				? {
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
							},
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
				: {})
		},
		{
			id: 'analytics',
			label: m.nav_analytics(),
			href: to.projectAnalytics(ws.slug, project.id),
			key: 'n'
		},
		{
			id: 'project-settings',
			label: m.nav_settings(),
			href: settings,
			divider: true,
			key: 's',
			pages: [
				{ id: 'settings-general', label: m.settings_general(), href: settings },
				...(shell.has('variables') && env
					? [
							{
								id: 'variables',
								label: m.nav_variables(),
								href: to.variables(ws.slug, project.id, env),
								key: 'v'
							}
						]
					: []),
				{
					id: 'imports',
					label: m.nav_imports(),
					href: to.projectImports(ws.slug, project.id),
					key: 'i'
				}
			]
		}
	];
}

/** Entry point to the Servers area (instance operators on a server with the fleet). */
export function serversEntry(shell: Shell): NavItem | null {
	return shell.operator
		? { id: 'servers', label: m.nav_servers(), href: to.servers(), key: 'f' }
		: null;
}

/** Sections of the Servers area, for the sidebar and the command palette. */
export function serversNav(shell: Pick<Shell, 'has'>): NavItem[] {
	return [
		{
			id: 'servers-overview',
			label: m.nav_overview(),
			href: to.servers(),
			exact: true,
			key: 'o'
		},
		{ id: 'servers-nodes', label: m.nav_nodes(), href: to.nodes(), key: 'n' },
		{
			id: 'servers-workloads',
			label: m.nav_workloads(),
			href: to.workloads(),
			key: 'w'
		},
		...(shell.has('databases')
			? [
					{
						id: 'servers-databases',
						label: m.nav_databases(),
						href: to.adminDatabases(),
						key: 'd'
					}
				]
			: []),
		{
			id: 'servers-operators',
			label: m.nav_operators(),
			href: to.operators(),
			key: 'p'
		},
		...(shell.has('github')
			? [
					{
						id: 'servers-github',
						label: 'GitHub',
						href: to.serversGithub(),
						key: 'g'
					}
				]
			: []),
		{
			id: 'servers-status',
			label: m.nav_status(),
			href: to.serversStatus(),
			key: 's'
		},
		{
			id: 'servers-audit',
			label: m.nav_audit(),
			href: to.serversAudit(),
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
			exact: true,
			key: 'p'
		},
		{
			id: 'account-security',
			label: m.nav_security(),
			href: to.security(),
			exact: true,
			key: 's'
		},
		{
			id: 'account-sessions',
			label: m.nav_sessions(),
			href: to.sessions(),
			exact: true,
			key: 'e'
		}
	];
}

export function isActive(pathname: string, href: string, exact = false): boolean {
	if (exact) return pathname === href;
	return pathname === href || pathname.startsWith(`${href}/`);
}

/** The list the sidebar shows for where you are, and under which name. */
export type Place = {
	label: string;
	/** Named on top of the list when the place is not a workspace (servers, account). */
	place?: { label: string; href: ResolvedPathname };
	items: NavItem[];
	/** Kept at the bottom: the way out of the workspace into another area. */
	foot?: NavItem;
};

/**
 * The one navigation of where you are: inside a project its sections, otherwise the workspace,
 * the servers area or the account. One level at a time.
 */
export function placeNav(shell: Shell, pathname: string): Place | null {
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

/** The section of an area the current URL is on: the deepest one whose address it starts with. */
export function activePage(item: NavItem, pathname: string): NavPage | undefined {
	let found: NavPage | undefined;
	for (const page of item.pages ?? [])
		if (isActive(pathname, page.href) && (!found || page.href.length > found.href.length))
			found = page;
	return found;
}

/** True on the area's own address and on any of its sections. */
export function inArea(item: NavItem, pathname: string): boolean {
	return isActive(pathname, item.href, item.exact) || activePage(item, pathname) !== undefined;
}

/** The area the current page belongs to. */
export function activeItem(place: Place | null, pathname: string): NavItem | undefined {
	return place?.items.find((item) => inArea(item, pathname));
}

/** Where `G` then `key` leads from here: an area, or a section that has its own key. */
export function shortcutTarget(place: Place | null, key: string): ResolvedPathname | undefined {
	if (!place) return undefined;
	const items = [...place.items, ...(place.foot ? [place.foot] : [])];
	return (
		items.find((item) => item.key === key)?.href ??
		items.flatMap((item) => item.pages ?? []).find((page) => page.key === key)?.href
	);
}
