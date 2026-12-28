import type { Role } from '#lib/api/types.js';
import { m } from '#lib/paraglide/messages.js';
import { to } from '#lib/routes.js';
import type { ResolvedPathname } from '$app/types';
import type { Feature, Shell } from './context.svelte';
import type { NavIconName } from './nav-icons.js';

/** A section of an area: one tab in the page's row. */
export type NavPage = {
	id: string;
	label: string;
	href: ResolvedPathname;
	/** `G` then this key goes here. */
	key?: string;
};

/** What a place is about, said by its icon's hue: what runs, who pays and signs in, what is measured. */
export type NavTone = 'sea' | 'violet' | 'magenta';

/** An area: one line in the sidebar. */
export type NavItem = {
	id: string;
	label: string;
	href: ResolvedPathname;
	/** Exact match only (overview), otherwise prefix match. */
	exact?: boolean;
	badge?: 'approvals' | 'alerts';
	/** A place that is new lately: a small "New" mark beside it. */
	fresh?: boolean;
	icon: NavIconName;
	/** The hue of the icon: which kind of thing the place is. Absent: neutral. */
	tone?: NavTone;
	/** Starts a group under this title. Empty: a group that needs no title. */
	group?: string;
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
	/** Only on the hosted cloud (plans and what a workspace pays for them). */
	cloud?: true;
	exact?: boolean;
	badge?: 'approvals' | 'alerts';
	/** New lately: a small "New" mark beside it. */
	fresh?: true;
	icon: NavIconName;
	tone?: NavTone;
	/** The titled group it belongs to. Absent: the workspace's own first group. */
	section?: keyof typeof WORKSPACE_GROUPS;
	key: string;
};

const WORKSPACE_GROUPS = {
	shared: m.nav_group_shared,
	activity: m.nav_group_activity
};

const WORKSPACE_NAV: Definition[] = [
	{
		// The workspace's home is its projects (the owner's six: Projects, Team, Integrations,
		// Usage, Billing, Settings).
		id: 'overview',
		icon: 'folders',
		label: m.nav_projects,
		href: to.workspace,
		exact: true,
		key: 'p'
	},
	{
		// Ready-made apps, and somebody's own compose file.
		id: 'apps',
		icon: 'layout-grid',
		key: 'c',
		label: m.nav_apps,
		href: to.apps,
		feature: 'apps',
		role: 'developer',
		fresh: true
	},
	{
		id: 'members',
		icon: 'users-round',
		key: 'm',
		label: m.nav_team,
		href: to.members,
		feature: 'members'
	},
	{
		id: 'integrations',
		icon: 'plug',
		key: 'n',
		label: m.nav_integrations,
		href: to.integrations,
		feature: 'compute'
	},
	{
		id: 'workspace-usage',
		icon: 'gauge',
		key: 'u',
		label: m.nav_usage,
		href: to.workspaceUsage,
		cloud: true
	},
	{
		id: 'workspace-plan',
		// What the workspace pays: a receipt. The card is Payments, what its customers pay.
		icon: 'receipt',
		key: 'i',
		label: m.nav_workspace_billing,
		href: to.workspacePlan,
		cloud: true
	},
	{
		id: 'settings',
		icon: 'settings',
		label: m.nav_settings,
		href: to.workspaceSettings,
		key: 's'
	},
	{
		id: 'workspace-database',
		section: 'shared',
		icon: 'database',
		tone: 'sea',
		key: 'd',
		label: m.nav_workspace_database,
		href: to.workspaceDatabase,
		feature: 'databases'
	},
	{
		id: 'workspace-people',
		section: 'shared',
		icon: 'user-round',
		tone: 'violet',
		key: 'o',
		label: m.nav_people,
		href: to.workspacePeople,
		feature: 'people',
		role: 'developer'
	},
	{
		id: 'workspace-auth',
		section: 'shared',
		icon: 'log-in',
		tone: 'violet',
		key: 'a',
		label: m.nav_signin,
		href: to.workspaceAuth,
		feature: 'auth'
	},
	{
		id: 'workspace-billing',
		section: 'shared',
		icon: 'credit-card',
		tone: 'violet',
		key: 'b',
		label: m.nav_payments,
		href: to.workspaceBilling,
		feature: 'billing'
	},
	{
		id: 'ledgers',
		section: 'shared',
		icon: 'book-open',
		tone: 'violet',
		label: m.nav_ledgers,
		href: to.ledgers,
		feature: 'ledger',
		key: 'l'
	},
	{
		id: 'approvals',
		section: 'activity',
		icon: 'stamp',
		key: 'r',
		label: m.nav_approvals,
		href: to.approvals,
		feature: 'approvals',
		role: 'admin',
		badge: 'approvals'
	},
	{
		id: 'alerts',
		section: 'activity',
		icon: 'bell',
		key: 'e',
		label: m.nav_alerts,
		href: to.alerts,
		feature: 'alerts',
		badge: 'alerts'
	},
	{
		id: 'audit',
		section: 'activity',
		icon: 'scroll-text',
		key: 'h',
		label: m.nav_audit,
		href: to.audit,
		feature: 'audit',
		role: 'admin'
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
		...(item.fresh ? { fresh: true } : {}),
		icon: item.icon,
		...(item.tone ? { tone: item.tone } : {})
	};
}

/**
 * The sections of a database, the overview first: the same for an environment's and for the
 * Workspace DB.
 */
function databasePages(
	href: (tab?: 'tables' | 'sql' | 'backups' | 'settings') => ResolvedPathname
): NavPage[] {
	return [
		{ id: 'db-overview', label: m.db_tab_overview(), href: href() },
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
		(item) =>
			(!item.feature || shell.has(item.feature)) &&
			(!item.role || shell.can(item.role)) &&
			(!item.cloud || shell.cloud)
	).map((item, i, shown) => ({
		...pick(item, item.href(ws.slug)),
		// A group's title sits on the first of its items this person can see.
		...(item.section && item.section !== shown[i - 1]?.section
			? { group: WORKSPACE_GROUPS[item.section]() }
			: i === 0 && !item.section
				? { group: m.nav_group_workspace() }
				: {}),
		...(item.id === 'workspace-database'
			? {
					pages: databasePages((tab) => to.workspaceDatabase(ws.slug, tab)),
					pagesLabel: m.db_tabs_label()
				}
			: {}),
		// Settings holds what is set once: the workspace itself, and the tokens that act for it.
		...(item.id === 'settings' && shell.has('tokens') && shell.can('admin')
			? {
					pages: [
						{
							id: 'settings-general',
							label: m.settings_general(),
							href: to.workspaceSettings(ws.slug)
						},
						{ id: 'tokens', label: m.nav_tokens(), href: to.tokens(ws.slug), key: 't' }
					]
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
 * Analytics v2 whole (`oxa-analytics`): the explorer, funnels, retention, paths, SQL and filters.
 * A self-hosted server's own analytics (`analytics_v2_embedded`) answer the overview and
 * realtime only, so nothing else is offered there.
 */
export const fullAnalytics = (shell: Pick<Shell, 'has'>): boolean =>
	shell.has('analytics_v2') && !shell.has('analytics_v2_embedded');

const ANALYTICS_TABS = {
	realtime: m.av2_tab_realtime,
	explore: m.av2_tab_explore,
	funnels: m.av2_tab_funnels,
	retention: m.av2_tab_retention,
	paths: m.av2_tab_paths
};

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
		{
			id: 'today',
			label: m.nav_today(),
			href: today,
			exact: true,
			key: 't',
			icon: 'sun',
			group: m.nav_group_project()
		},
		{
			id: 'compute',
			icon: 'box',
			tone: 'sea',
			group: m.nav_group_build(),
			label: m.nav_compute(),
			href: env ? compute() : today,
			key: 'c',
			...(env && shell.has('compute')
				? {
						pages: [
							{ id: 'compute-overview', label: m.compute_tab_overview(), href: compute() },
							{
								id: 'compute-services',
								label: m.compute_tab_services(),
								href: compute('services')
							},
							{
								id: 'compute-deployments',
								label: m.compute_tab_deployments(),
								href: compute('deployments')
							},
							{ id: 'compute-domains', label: m.compute_tab_domains(), href: compute('domains') },
							{ id: 'compute-logs', label: m.compute_tab_logs(), href: compute('logs') },
							{
								id: 'compute-terminal',
								label: m.compute_tab_terminal(),
								href: compute('terminal')
							},
							...(shell.has('sandboxes')
								? [
										{
											id: 'compute-sandboxes',
											label: m.sandboxes_title(),
											href: compute('sandboxes')
										}
									]
								: [])
						]
					}
				: {})
		},
		{
			id: 'database',
			icon: 'database',
			tone: 'sea',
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
		// What an app, or a service of the project's own, keeps on disks is backed up each night.
		...((shell.has('apps') && project.app) || shell.disks
			? [
					{
						id: 'backups',
						icon: 'rotate-ccw-clock' as const,
						tone: 'sea' as const,
						label: m.nav_backups(),
						href: to.projectBackups(ws.slug, project.id)
					}
				]
			: []),
		{
			id: 'auth',
			icon: 'user-round',
			tone: 'violet',
			group: m.nav_group_customers(),
			label: m.nav_auth(),
			href: auth(),
			key: 'a',
			...(shell.has('auth')
				? {
						pages: [
							{ id: 'auth-users', label: m.enduser_tab_users(), href: auth() },
							{ id: 'auth-sign-up', label: m.enduser_tab_signup(), href: auth('sign-up') },
							{ id: 'auth-sign-in', label: m.enduser_tab_signin(), href: auth('sign-in') },
							{
								id: 'auth-attributes',
								label: m.enduser_tab_attributes(),
								href: auth('attributes')
							}
						]
					}
				: {})
		},
		{
			id: 'billing',
			icon: 'credit-card',
			tone: 'violet',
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
			icon: 'chart-column',
			tone: 'magenta',
			group: m.nav_group_insight(),
			label: m.nav_analytics(),
			href: to.projectAnalytics(ws.slug, project.id),
			key: 'n',
			...(fullAnalytics(shell) ? { fresh: true } : {}),
			// Analytics v2: one page per question with oxa-analytics, the overview and realtime
			// without it; v1 is the one page otherwise.
			...(shell.has('analytics') && shell.has('analytics_v2') && env
				? {
						pages: [
							{
								id: 'analytics-overview',
								label: m.av2_tab_overview(),
								href: to.projectAnalytics(ws.slug, project.id)
							},
							...(fullAnalytics(shell)
								? (['realtime', 'explore', 'funnels', 'retention', 'paths'] as const)
								: (['realtime'] as const)
							).map((tab) => ({
								id: `analytics-${tab}`,
								label: ANALYTICS_TABS[tab](),
								href: to.projectAnalytics(ws.slug, project.id, tab)
							})),
							...(fullAnalytics(shell) && shell.can('developer')
								? [
										{
											id: 'analytics-sql',
											label: m.av2_tab_sql(),
											href: to.projectAnalytics(ws.slug, project.id, 'sql')
										}
									]
								: [])
						]
					}
				: {})
		},
		{
			id: 'project-settings',
			label: m.nav_settings(),
			href: settings,
			icon: 'settings',
			group: m.nav_group_configuration(),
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
				...((shell.has('auth') || shell.has('billing')) && env
					? [
							{
								id: 'webhooks',
								label: m.webhook_tab(),
								href: to.webhooks(ws.slug, project.id, env)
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

/**
 * Places of the hosted cloud only: the admin console of every customer and their money, and
 * the placement of analytics shards. A self-hosted install has none of them (the API answers
 * 404 there too).
 */
const CLOUD_ONLY = new Set([
	'admin-workspaces',
	'admin-projects',
	'admin-users',
	'admin-subscriptions',
	'admin-approvals',
	'admin-payments',
	'admin-invoices',
	'admin-plans',
	'admin-compute',
	'servers-analytics'
]);

/**
 * The admin console (operators, admin.md): every customer, their money, then the
 * infrastructure, then the console's own settings. For the sidebar and the command palette.
 * On a self-hosted install, only the infrastructure and the settings.
 */
export function serversNav(shell: Pick<Shell, 'has' | 'cloud'>): NavItem[] {
	return serverPlaces(shell).filter((item) =>
		shell.cloud ? !SELF_HOST_ONLY.has(item.id) : !CLOUD_ONLY.has(item.id)
	);
}

/** The installation's own backup and storage: a self-hosted server's settings (self-host.md). */
const SELF_HOST_ONLY = new Set(['servers-installation']);

function serverPlaces(shell: Pick<Shell, 'has'>): NavItem[] {
	return [
		{
			id: 'admin-workspaces',
			icon: 'building',
			group: m.nav_group_customers(),
			label: m.admin_workspaces(),
			href: to.adminWorkspaces(),
			key: 'k'
		},
		{
			id: 'admin-projects',
			icon: 'folders',
			label: m.nav_projects(),
			href: to.adminProjects(),
			key: 'r'
		},
		{
			id: 'admin-users',
			icon: 'users-round',
			label: m.admin_users(),
			href: to.adminUsers(),
			key: 'u'
		},
		{
			id: 'admin-subscriptions',
			icon: 'repeat',
			group: m.nav_group_money(),
			label: m.admin_subscriptions(),
			href: to.adminSubscriptions(),
			key: 'b'
		},
		{
			id: 'admin-approvals',
			icon: 'stamp',
			label: m.admin_approvals(),
			href: to.adminApprovals(),
			key: 'v'
		},
		{
			id: 'admin-payments',
			icon: 'credit-card',
			label: m.nav_payments(),
			href: to.adminPayments(),
			key: 'y'
		},
		{
			id: 'admin-invoices',
			icon: 'receipt',
			label: m.platform_invoices(),
			href: to.adminInvoices(),
			key: 'i'
		},
		{
			id: 'admin-plans',
			icon: 'tag',
			label: m.admin_plans(),
			href: to.adminPlans(),
			key: 'l'
		},
		{
			id: 'servers-overview',
			icon: 'gauge',
			group: m.nav_group_infrastructure(),
			label: m.nav_capacity(),
			href: to.servers(),
			exact: true,
			key: 'o'
		},
		{
			id: 'admin-compute',
			icon: 'box',
			label: m.nav_compute(),
			href: to.adminCompute(),
			key: 'c'
		},
		{ id: 'servers-nodes', label: m.nav_nodes(), href: to.nodes(), key: 'n', icon: 'server' },
		{
			id: 'servers-workloads',
			icon: 'container',
			label: m.nav_workloads(),
			href: to.workloads(),
			key: 'w'
		},
		...(shell.has('databases')
			? [
					{
						id: 'servers-databases',
						icon: 'database' as const,
						label: m.nav_databases(),
						href: to.adminDatabases(),
						key: 'd'
					}
				]
			: []),
		...(fullAnalytics(shell)
			? [
					{
						id: 'servers-analytics',
						icon: 'chart-column' as const,
						label: m.nav_analytics(),
						href: to.serversAnalytics(),
						key: 'a',
						fresh: true
					}
				]
			: []),
		{
			id: 'servers-status',
			icon: 'activity',
			label: m.nav_status(),
			href: to.serversStatus(),
			key: 's'
		},
		{
			id: 'servers-operators',
			icon: 'shield-check',
			group: m.nav_group_settings(),
			label: m.nav_operators(),
			href: to.operators(),
			key: 'p'
		},
		...(shell.has('github')
			? [
					{
						id: 'servers-github',
						icon: 'plug' as const,
						label: 'GitHub',
						href: to.serversGithub(),
						key: 'g'
					}
				]
			: []),
		{
			id: 'servers-installation',
			icon: 'settings',
			label: m.nav_installation(),
			href: to.serversInstallation(),
			key: 'b'
		},
		{
			id: 'servers-audit',
			icon: 'scroll-text',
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
			icon: 'user-round',
			label: m.nav_profile(),
			href: to.account(),
			exact: true,
			key: 'p'
		},
		{
			id: 'account-security',
			icon: 'shield-check',
			label: m.nav_security(),
			href: to.security(),
			exact: true,
			key: 's'
		},
		{
			id: 'account-sessions',
			icon: 'monitor-smartphone',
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

/** The admin console's own pages (the servers' pages are part of it too). */
const ADMIN = '/admin';

/** The list the sidebar shows for where you are, and under which name. */
export type Place = {
	label: string;
	/** Named on top of the list when the place is not a workspace (servers, account). */
	place?: { label: string; href: ResolvedPathname };
	items: NavItem[];
};

/**
 * The one navigation of where you are: inside a project its sections, otherwise the workspace,
 * the servers area or the account. One level at a time.
 */
export function placeNav(shell: Shell, pathname: string): Place | null {
	if (shell.project && shell.workspace)
		return { label: m.nav_project_label(), items: projectNav(shell) };
	if (shell.operator && (isActive(pathname, to.servers()) || isActive(pathname, ADMIN)))
		// A self-hosted install has no admin page: its operators' area is the server.
		return {
			label: shell.cloud ? m.nav_admin_label() : m.nav_server_label(),
			place: shell.cloud
				? { label: m.nav_admin(), href: to.adminWorkspaces() }
				: { label: m.nav_server(), href: to.servers() },
			items: serversNav(shell)
		};
	if (isActive(pathname, to.account()))
		return {
			label: m.nav_account_label(),
			place: { label: m.nav_account(), href: to.account() },
			items: accountNav()
		};
	if (!shell.workspace) return null;
	// Not paid yet: the workspace has no places, only its payment.
	if ((shell.workspace as { status?: string }).status === 'pending_payment') return null;
	// The servers are the operators' business: their way in is the account menu, not this list.
	return { label: m.nav_workspace_label(), items: workspaceNav(shell) };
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
	return (
		place.items.find((item) => item.key === key)?.href ??
		place.items.flatMap((item) => item.pages ?? []).find((page) => page.key === key)?.href
	);
}
