import type { Role } from '#lib/api/types.js';
import { m } from '#lib/paraglide/messages.js';
import { to } from '#lib/routes.js';
import type { ResolvedPathname } from '$app/types';
import ActivityIcon from '@lucide/svelte/icons/activity';
import BoxesIcon from '@lucide/svelte/icons/boxes';
import HouseIcon from '@lucide/svelte/icons/house';
import KeyRoundIcon from '@lucide/svelte/icons/key-round';
import ServerIcon from '@lucide/svelte/icons/server';
import SettingsIcon from '@lucide/svelte/icons/settings';
import ShieldCheckIcon from '@lucide/svelte/icons/shield-check';
import UsersIcon from '@lucide/svelte/icons/users';
import type { Feature, Shell } from './context.svelte';

export type NavItem = {
	id: string;
	label: string;
	href: ResolvedPathname;
	icon: typeof HouseIcon;
	/** Exact match only (overview), otherwise prefix match. */
	exact?: boolean;
	badge?: 'approvals';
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
};

const WORKSPACE_NAV: Definition[] = [
	{ id: 'overview', label: m.nav_overview, href: to.workspace, icon: HouseIcon, exact: true },
	{
		id: 'projects',
		label: m.nav_projects,
		href: to.projects,
		icon: BoxesIcon,
		feature: 'projects'
	},
	{ id: 'members', label: m.nav_members, href: to.members, icon: UsersIcon, feature: 'members' },
	{
		id: 'tokens',
		label: m.nav_tokens,
		href: to.tokens,
		icon: KeyRoundIcon,
		feature: 'tokens',
		role: 'admin'
	},
	{
		id: 'approvals',
		label: m.nav_approvals,
		href: to.approvals,
		icon: ShieldCheckIcon,
		feature: 'approvals',
		role: 'admin',
		badge: 'approvals'
	},
	{
		id: 'audit',
		label: m.nav_audit,
		href: to.audit,
		icon: ActivityIcon,
		feature: 'audit',
		role: 'admin'
	},
	{ id: 'settings', label: m.nav_settings, href: to.workspaceSettings, icon: SettingsIcon }
];

/** Workspace sections the current user may see, given server features and their role. */
export function workspaceNav(shell: Shell): NavItem[] {
	const ws = shell.workspace;
	if (!ws) return [];
	return WORKSPACE_NAV.filter(
		(item) => (!item.feature || shell.has(item.feature)) && (!item.role || shell.can(item.role))
	).map((item) => ({
		id: item.id,
		label: item.label(),
		href: item.href(ws.slug),
		icon: item.icon,
		...(item.exact ? { exact: true } : {}),
		...(item.badge ? { badge: item.badge } : {})
	}));
}

/** Entry point to the Servers area (instance operators on a server with the fleet). */
export function serversEntry(shell: Shell): NavItem | null {
	return shell.operator
		? { id: 'servers', label: m.nav_servers(), href: to.servers(), icon: ServerIcon }
		: null;
}

/** Sections of the Servers area, for the second-level panel and the command palette. */
export function serversNav(shell: Pick<Shell, 'has'>): {
	id: string;
	label: string;
	href: ResolvedPathname;
	exact?: boolean;
}[] {
	return [
		{ id: 'servers-overview', label: m.nav_overview(), href: to.servers(), exact: true },
		{ id: 'servers-nodes', label: m.nav_nodes(), href: to.nodes() },
		{ id: 'servers-workloads', label: m.nav_workloads(), href: to.workloads() },
		...(shell.has('databases')
			? [{ id: 'servers-databases', label: m.nav_databases(), href: to.adminDatabases() }]
			: []),
		{ id: 'servers-operators', label: m.nav_operators(), href: to.operators() },
		{ id: 'servers-audit', label: m.nav_audit(), href: to.serversAudit() }
	];
}

export function isActive(pathname: string, href: string, exact = false): boolean {
	if (exact) return pathname === href;
	return pathname === href || pathname.startsWith(`${href}/`);
}
