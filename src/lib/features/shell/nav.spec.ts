import type { Account, Environment, Project, Workspace } from '#lib/api/types.js';
import { describe, expect, it } from 'vitest';
import { m } from '#lib/paraglide/messages.js';
import { Shell } from './context.svelte';
import {
	activeItem,
	activePage,
	placeNav,
	serversNav,
	shortcutTarget,
	workspaceNav,
	type Place
} from './nav';

const workspace = { id: 'w1', slug: 'acme', name: 'Acme', role: 'owner' } as Workspace;
const project = { id: 'p1', slug: 'storefront', name: 'Storefront' } as Project;
const production = { id: 'e1', name: 'production', kind: 'production' } as Environment;
const FEATURES = [
	'projects',
	'databases',
	'compute',
	'auth',
	'billing',
	'ledger',
	'analytics',
	'variables',
	'approvals',
	'audit',
	'members',
	'tokens',
	'fleet',
	'github'
];

function shell(
	at: {
		project?: boolean;
		/** The project is an app from the store. */
		app?: boolean;
		operator?: boolean;
		workspace?: boolean;
		cloud?: boolean;
		/** Its own services keep something on disks. */
		disks?: boolean;
		/** What the server can do besides `FEATURES`. */
		also?: string[];
	} = {}
): Shell {
	const open = at.app
		? { ...project, app: { name: 'WordPress' } as Project['app'] }
		: at.project
			? project
			: undefined;
	return new Shell(() => ({
		account: { operator: at.operator ?? false } as Account,
		workspaces: [workspace],
		workspace: at.workspace === false ? undefined : workspace,
		project: open,
		projectGone: false,
		environments: open ? [production] : [],
		environment: open ? production : undefined,
		features: new Set([...FEATURES, ...(at.also ?? [])]),
		cloud: at.cloud ?? false,
		disks: at.disks ?? false
	}));
}

const keys = (place: Place) =>
	[
		...place.items,
		...place.items.flatMap((item) => (item.pages ?? []).filter((page) => page.key))
	].map((item) => item.key);

describe('placeNav', () => {
	it('shows the project inside a project and the workspace outside', () => {
		expect(placeNav(shell({ project: true }), '/w/acme/p/p1')?.items[1]?.id).toBe('compute');
		expect(placeNav(shell(), '/w/acme')?.items[1]?.id).toBe('members');
		expect(placeNav(shell({ workspace: false }), '/')).toBeNull();
	});

	it('names the place where there is no workspace', () => {
		expect(placeNav(shell({ operator: true }), '/servers/nodes')?.place?.label).toBeTruthy();
		expect(placeNav(shell(), '/account/security')?.place?.label).toBeTruthy();
		// Not an operator: the servers area does not exist for them.
		expect(placeNav(shell(), '/servers')?.place).toBeUndefined();
	});

	it('gives every area of a place its own shortcut key', () => {
		for (const place of [
			placeNav(shell({ project: true }), '/w/acme/p/p1'),
			placeNav(shell({ operator: true }), '/w/acme'),
			placeNav(shell({ operator: true }), '/servers'),
			placeNav(shell(), '/account')
		]) {
			const all = keys(place!);
			expect(all.every((key) => key && /^[a-z]$/.test(key))).toBe(true);
			expect(new Set(all).size).toBe(all.length);
		}
	});
});

describe('what the server answers decides what is offered', () => {
	const analytics = (...also: string[]) =>
		placeNav(shell({ project: true, also }), '/w/acme/p/p1')?.items.find(
			(item) => item.id === 'analytics'
		);

	it('offers every analytics page with oxa-analytics, two without it, one with the counters', () => {
		expect(analytics('analytics_v2')?.pages?.map((page) => page.id)).toEqual([
			'analytics-overview',
			'analytics-realtime',
			'analytics-explore',
			'analytics-funnels',
			'analytics-retention',
			'analytics-paths',
			'analytics-sql'
		]);
		const own = analytics('analytics_v2', 'analytics_v2_embedded');
		expect(own?.pages?.map((page) => page.id)).toEqual([
			'analytics-overview',
			'analytics-realtime'
		]);
		expect(own?.fresh).toBeUndefined();
		expect(analytics()?.pages).toBeUndefined();
	});

	it('keeps the shards of oxa-analytics out of an operator area without it', () => {
		const ids = (...also: string[]) =>
			serversNav(shell({ operator: true, cloud: true, also })).map((item) => item.id);
		expect(ids('analytics_v2')).toContain('servers-analytics');
		expect(ids('analytics_v2', 'analytics_v2_embedded')).not.toContain('servers-analytics');
	});

	it('lists people only where a server answers for them', () => {
		const ids = (...also: string[]) => workspaceNav(shell({ also })).map((item) => item.id);
		expect(ids()).not.toContain('workspace-people');
		expect(ids('people')).toContain('workspace-people');
	});
});

describe('sections of an area', () => {
	const place = placeNav(shell({ project: true }), '/w/acme/p/p1');
	const base = '/w/acme/p/p1';

	it('finds the area and its section from the address', () => {
		const at = `${base}/env/production/database/tables`;
		const area = activeItem(place, at)!;
		expect(area.id).toBe('database');
		expect(activePage(area, at)?.id).toBe('db-tables');
		// The overview is the first section, at the area's own address.
		const overview = `${base}/env/production/database`;
		expect(activeItem(place, overview)?.id).toBe('database');
		expect(activePage(area, overview)?.id).toBe('db-overview');
		const compute = `${base}/env/production/compute`;
		expect(activePage(activeItem(place, compute)!, compute)?.id).toBe('compute-overview');
		const services = `${compute}/services`;
		expect(activePage(activeItem(place, services)!, services)?.id).toBe('compute-services');
	});

	it('keeps a section selected on the pages below it', () => {
		const at = `${base}/auth/users/u1`;
		expect(activePage(activeItem(place, at)!, at)?.id).toBe('auth-users');
	});

	it('has no sections for a one-page area', () => {
		expect(activeItem(place, `${base}/analytics`)?.pages).toBeUndefined();
		expect(activeItem(place, base)?.id).toBe('today');
	});

	it('lists the backups of the disks, of an app and of a service of its own', () => {
		const ids = (of: Shell) => placeNav(of, base)!.items.map((item) => item.id);
		expect(ids(shell({ project: true, also: ['apps'] }))).not.toContain('backups');
		expect(ids(shell({ project: true, disks: true }))).toContain('backups');
		expect(ids(shell({ app: true, also: ['apps'] }))).toContain('backups');
		// A server without the store has none, whatever a project says.
		expect(ids(shell({ app: true }))).not.toContain('backups');
	});

	it('keeps variables and imports under the settings', () => {
		const variables = `${base}/env/production/variables`;
		expect(activeItem(place, variables)?.id).toBe('project-settings');
		expect(activePage(activeItem(place, variables)!, variables)?.id).toBe('variables');
		expect(activeItem(place, `${base}/imports/i1`)?.id).toBe('project-settings');
	});
});

describe('shortcutTarget', () => {
	it('leads to the area with that key, and nowhere for an unknown one', () => {
		const place = placeNav(shell({ project: true }), '/w/acme/p/p1');
		expect(shortcutTarget(place, 'd')).toBe('/w/acme/p/p1/env/production/database');
		expect(shortcutTarget(place, 'v')).toBe('/w/acme/p/p1/env/production/variables');
		expect(shortcutTarget(place, 'z')).toBeUndefined();
		expect(shortcutTarget(null, 'd')).toBeUndefined();
	});
});

describe('cloud mode', () => {
	const ids = (items: { id: string }[]) => items.map((item) => item.id);

	it('shows the admin console, shards and plans only on the hosted cloud', () => {
		const selfHost = ids(serversNav(shell({ operator: true })));
		expect(selfHost.filter((id) => id.startsWith('admin-'))).toEqual([]);
		expect(selfHost).toContain('servers-nodes');
		expect(selfHost).toContain('servers-operators');
		const cloud = ids(serversNav(shell({ operator: true, cloud: true })));
		expect(cloud).toContain('admin-workspaces');
		expect(cloud).toContain('admin-plans');
		// The installation's backup and storage belong to a self-hosted server.
		expect(selfHost).toContain('servers-installation');
		expect(cloud).not.toContain('servers-installation');

		expect(ids(workspaceNav(shell()))).not.toContain('workspace-plan');
		expect(ids(workspaceNav(shell()))).not.toContain('workspace-usage');
		expect(ids(workspaceNav(shell({ cloud: true })))).toContain('workspace-plan');
	});

	it("names the operators' area Server on a self-hosted install, Admin on the hosted edition", () => {
		const selfHost = placeNav(shell({ operator: true }), '/servers/nodes');
		expect(selfHost?.place?.label).toBe(m.nav_server());
		expect(selfHost?.label).toBe(m.nav_server_label());
		const cloud = placeNav(shell({ operator: true, cloud: true }), '/servers');
		expect(cloud?.place?.label).toBe(m.nav_admin());
		expect(cloud?.label).toBe(m.nav_admin_label());
		expect(m.nav_server_label()).not.toBe(m.nav_admin_label());
	});

	it('leads a self-hosted operator to the servers, not to the admin console', () => {
		expect(placeNav(shell({ operator: true }), '/servers/nodes')?.place?.href).toBe('/servers');
		expect(placeNav(shell({ operator: true, cloud: true }), '/servers')?.place?.href).toBe(
			'/admin/workspaces'
		);
	});
});
