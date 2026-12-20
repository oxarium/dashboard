import { describe, expect, it } from 'vitest';
import type { DatabaseStatus, Role } from '#lib/api/types.js';
import { DATABASE_STATUSES } from './constants';
import { gate, isProductionDatabase, roleGate, statusGate, type DbAction } from './permissions';

const ROLES: (Role | undefined)[] = [undefined, 'viewer', 'developer', 'admin', 'owner'];

/** contract/database.md, "Permissions and approvals": lowest role outside and on production. */
const TABLE: Record<DbAction, [string, string]> = {
	view: ['viewer', 'viewer'],
	query_read: ['developer', 'developer'],
	session_readonly: ['developer', 'developer'],
	create: ['developer', 'admin'],
	query_write: ['developer', 'admin'],
	session_write: ['developer', 'admin'],
	restore: ['developer', 'admin'],
	rotate: ['developer', 'admin'],
	extension: ['developer', 'admin'],
	backup: ['developer', 'admin'],
	settings: ['admin', 'admin'],
	delete: ['admin', 'admin'],
	workspace_create: ['admin', 'admin'],
	workspace_access: ['admin', 'admin'],
	reveal: ['admin', 'admin']
};
const RANK = ['viewer', 'developer', 'admin', 'owner'];
const atLeast = (role: Role | undefined, min: string) =>
	role !== undefined && RANK.indexOf(role) >= RANK.indexOf(min);

describe('roleGate', () => {
	for (const [action, [base, production]] of Object.entries(TABLE) as [
		DbAction,
		[string, string]
	][]) {
		it(`${action}: ${base}+ (production: ${production}+)`, () => {
			for (const role of ROLES) {
				expect(roleGate(role, action, false).allowed, `${role} outside`).toBe(atLeast(role, base));
				expect(roleGate(role, action, true).allowed, `${role} on production`).toBe(
					atLeast(role, production)
				);
			}
		});
	}

	it('explains a refusal, mentioning production where it is the reason', () => {
		const developerOnProd = roleGate('developer', 'restore', true);
		const viewer = roleGate('viewer', 'query_read', false);
		const developerSettings = roleGate('developer', 'settings', false);
		expect(developerOnProd.allowed).toBe(false);
		expect(viewer.allowed).toBe(false);
		expect(developerSettings.allowed).toBe(false);
		if (developerOnProd.allowed || viewer.allowed || developerSettings.allowed) return;
		expect(developerOnProd.reason).not.toBe(developerSettings.reason);
		expect(viewer.reason).not.toBe(developerSettings.reason);
		for (const reason of [developerOnProd.reason, viewer.reason, developerSettings.reason]) {
			expect(reason.length).toBeGreaterThan(5);
		}
	});
});

describe('statusGate', () => {
	const changes: DbAction[] = [
		'query_read',
		'restore',
		'rotate',
		'extension',
		'backup',
		'settings'
	];

	it.each(['restoring', 'moving', 'provisioning', 'deleting'] as DatabaseStatus[])(
		'locks changes while %s',
		(status) => {
			for (const action of changes) expect(statusGate(status, action).allowed, action).toBe(false);
			expect(statusGate(status, 'view').allowed).toBe(true);
		}
	);

	it('lets sleeping databases be used (the next connection wakes them)', () => {
		for (const action of changes) expect(statusGate('sleeping', action).allowed, action).toBe(true);
	});

	it('allows restore and delete on a failed database, but not queries', () => {
		expect(statusGate('failed', 'restore').allowed).toBe(true);
		expect(statusGate('failed', 'delete').allowed).toBe(true);
		expect(statusGate('failed', 'query_read').allowed).toBe(false);
		expect(statusGate('failed', 'session_readonly').allowed).toBe(false);
	});

	it('has an answer for every status', () => {
		for (const status of DATABASE_STATUSES) {
			for (const action of Object.keys(TABLE) as DbAction[]) {
				const result = statusGate(status, action);
				if (!result.allowed) expect(result.reason, `${status}/${action}`).toBeTruthy();
			}
		}
	});
});

describe('gate', () => {
	it('reports the role first, then the state', () => {
		const viewerRestoring = gate('viewer', 'restore', { status: 'restoring' }, false);
		const adminRestoring = gate('admin', 'restore', { status: 'restoring' }, true);
		expect(viewerRestoring).toEqual(roleGate('viewer', 'restore', false));
		expect(adminRestoring).toEqual(statusGate('restoring', 'restore'));
		expect(gate('admin', 'restore', { status: 'ready' }, true).allowed).toBe(true);
	});

	it('treats the Workspace DB like production', () => {
		expect(isProductionDatabase({ kind: 'workspace' }, undefined)).toBe(true);
		expect(isProductionDatabase({ kind: 'project' }, 'production')).toBe(true);
		expect(isProductionDatabase({ kind: 'project' }, 'preview')).toBe(false);
	});
});
