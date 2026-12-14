import type { Account, Environment, Project, Workspace } from '#lib/api/types.js';
import { describe, expect, it } from 'vitest';
import { Shell } from './context.svelte';
import { activeItem, activePage, railNav, shortcutTarget, type Rail } from './nav';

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

function shell(at: { project?: boolean; operator?: boolean; workspace?: boolean } = {}): Shell {
	return new Shell(() => ({
		account: { operator: at.operator ?? false } as Account,
		workspaces: [workspace],
		workspace: at.workspace === false ? undefined : workspace,
		project: at.project ? project : undefined,
		environments: at.project ? [production] : [],
		environment: at.project ? production : undefined,
		features: new Set(FEATURES)
	}));
}

const keys = (rail: Rail) =>
	[...rail.items, ...(rail.foot ? [rail.foot] : [])].map((item) => item.key);

describe('railNav', () => {
	it('shows the project inside a project and the workspace outside', () => {
		expect(railNav(shell({ project: true }), '/w/acme/p/p1')?.items[1]?.id).toBe('compute');
		expect(railNav(shell(), '/w/acme')?.items[1]?.id).toBe('projects');
		expect(railNav(shell({ workspace: false }), '/')).toBeNull();
	});

	it('names the place in the breadcrumb where there is no workspace', () => {
		expect(railNav(shell({ operator: true }), '/servers/nodes')?.place?.label).toBeTruthy();
		expect(railNav(shell(), '/account/security')?.place?.label).toBeTruthy();
		// Not an operator: the servers area does not exist for them.
		expect(railNav(shell(), '/servers')?.place).toBeUndefined();
	});

	it('gives every area of a rail its own shortcut key', () => {
		for (const rail of [
			railNav(shell({ project: true }), '/w/acme/p/p1'),
			railNav(shell({ operator: true }), '/w/acme'),
			railNav(shell({ operator: true }), '/servers'),
			railNav(shell(), '/account')
		]) {
			const all = keys(rail!);
			expect(all.every((key) => key && /^[a-z]$/.test(key))).toBe(true);
			expect(new Set(all).size).toBe(all.length);
		}
	});
});

describe('pages of an area', () => {
	const rail = railNav(shell({ project: true }), '/w/acme/p/p1');
	const base = '/w/acme/p/p1';

	it('finds the area and its page from the address', () => {
		const at = `${base}/env/production/database/tables`;
		const area = activeItem(rail, at)!;
		expect(area.id).toBe('database');
		expect(activePage(area, at)?.id).toBe('db-tables');
		expect(activePage(area, `${base}/env/production/database`)?.id).toBe('db-overview');
	});

	it('keeps a page selected on the pages below it', () => {
		const at = `${base}/auth/users/u1`;
		expect(activePage(activeItem(rail, at)!, at)?.id).toBe('auth-users');
	});

	it('has no second column for a one-page area', () => {
		expect(activeItem(rail, `${base}/analytics`)?.pages).toBeUndefined();
		expect(activeItem(rail, base)?.id).toBe('project-overview');
	});
});

describe('shortcutTarget', () => {
	it('leads to the area with that key, and nowhere for an unknown one', () => {
		const rail = railNav(shell({ project: true }), '/w/acme/p/p1');
		expect(shortcutTarget(rail, 'd')).toBe('/w/acme/p/p1/env/production/database');
		expect(shortcutTarget(rail, 'z')).toBeUndefined();
		expect(shortcutTarget(null, 'd')).toBeUndefined();
	});
});
