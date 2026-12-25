import { overwriteGetLocale } from '#lib/paraglide/runtime.js';
import { beforeEach, describe, expect, it } from 'vitest';
import type { ImportReport, ImportState } from './api';
import { checkStart, databaseUrlProblem, startBody, type StartInput } from './form';
import {
	canCancel,
	closedToServer,
	closedToVisitors,
	countEntries,
	cutoverPlan,
	cutoverSteps,
	errorText,
	extensionGroups,
	isCutoverError,
	isOpen,
	nextLook,
	policyGroups,
	pollInterval,
	STEPS,
	stepIndex,
	tableTotals,
	unmetWhy,
	withoutPassword,
	type Rls
} from './status';

const SECRET = 'S3cr3t-pa55word';
const URL = `postgresql://postgres:${SECRET}@db.abcd.supabase.co:5432/postgres?sslmode=require`;

const input = (over: Partial<StartInput> = {}): StartInput => ({
	supabase: true,
	databaseUrl: URL,
	caCertificate: '',
	vercel: false,
	token: '',
	project: '',
	teamId: '',
	requestCutover: false,
	...over
});

describe('polling', () => {
	it('polls fast while the import moves, slowly while it waits for a person, never at rest', () => {
		for (const state of ['queued', 'importing', 'verifying', 'cutover_queued', 'cutting_over'])
			expect(pollInterval(state as ImportState), state).toBe(2_000);
		expect(pollInterval('awaiting_approval')).toBe(5_000);
		for (const state of ['ready', 'completed', 'failed', 'canceled', 'expired'])
			expect(pollInterval(state as ImportState), state).toBe(false);
	});

	it('looks again when an import is due to expire, if that comes first', () => {
		const now = Date.parse('2026-12-13T10:00:00Z');
		const inSeconds = (s: number) => new Date(now + s * 1000).toISOString();
		expect(nextLook(false, null, now)).toBe(false);
		expect(nextLook(false, inSeconds(30), now)).toBe(31_000);
		expect(nextLook(5_000, inSeconds(30), now)).toBe(5_000);
		expect(nextLook(false, inSeconds(-5), now)).toBe(1_000);
		expect(nextLook(false, inSeconds(7 * 24 * 3600), now)).toBe(false);
	});

	it('knows which imports are open and which may still be canceled', () => {
		expect(isOpen('ready')).toBe(true);
		expect(isOpen('cutting_over')).toBe(true);
		expect(isOpen('expired')).toBe(false);
		expect(canCancel('awaiting_approval')).toBe(true);
		expect(canCancel('cutover_queued')).toBe(false);
		expect(canCancel('completed')).toBe(false);
	});

	it('places each state on the way to production', () => {
		expect(stepIndex('queued')).toBe(0);
		expect(stepIndex('cutover_queued')).toBe(STEPS.indexOf('cutting_over'));
		expect(stepIndex('awaiting_approval')).toBe(STEPS.indexOf('awaiting_approval'));
		expect(stepIndex('completed')).toBe(STEPS.length);
	});
});

describe('errors', () => {
	beforeEach(() => overwriteGetLocale(() => 'en'));

	it('says what to do, worded for an import or a cutover attempt', () => {
		expect(errorText('interrupted', false)).toContain('Start a new import');
		expect(errorText('interrupted', true)).toContain('does what is still missing');
		expect(errorText('data_api_changed', true)).toContain('Start a new import');
		expect(errorText('auth_disabled', true)).toContain('Sign-in settings');
		expect(errorText('target_too_small', false)).toContain('Nothing was written');
		expect(errorText('internal', false)).toContain('instance operator');
		expect(errorText('something_new', false)).toContain('something_new');
	});

	it('treats an error on a ready import as a cutover attempt that stopped', () => {
		const error = { code: 'interrupted' as const, message: 'x' };
		expect(isCutoverError({ state: 'ready', error })).toBe(true);
		expect(isCutoverError({ state: 'failed', error })).toBe(false);
		expect(isCutoverError({ state: 'ready', error: null })).toBe(false);
	});
});

describe('report', () => {
	const report: ImportReport = {
		database: {
			tables: [
				{ schema: 'public', name: 'a', status: 'imported', rows_read: 10, rows_written: 10 },
				{ schema: 'public', name: 'b', status: 'imported', rows_read: 5, rows_written: 4 },
				{ schema: 'public', name: 'c', status: 'failed', rows_read: null, rows_written: null }
			],
			extensions: [
				{ name: 'plpgsql', status: 'builtin' },
				{ name: 'pgcrypto', status: 'installed' },
				{ name: 'uuid-ossp', status: 'not_allowed' },
				{ name: 'vector', status: 'pending' }
			]
		},
		auth: { users: 10, importable: 8, with_password: 5, skipped: { anonymous: 2, deleted: 0 } },
		vercel: {
			variables: [
				{ key: 'A', status: ['preview', 'staged'] },
				{ key: 'B', status: ['unreadable'] }
			],
			domains: [
				{ name: 'x.example.com', status: 'staged' },
				{ name: 'x.vercel.app', status: 'invalid' }
			]
		}
	};

	it('counts tables and lists the ones that need a look', () => {
		const totals = tableTotals(report.database);
		expect(totals).toMatchObject({ total: 3, imported: 2, rows: 14 });
		expect(totals.problems.map((t) => t.name)).toEqual(['b', 'c']);
	});

	it('groups extensions into carried over, on their way and not available', () => {
		const groups = extensionGroups(report.database?.extensions);
		expect(groups.carried.map((e) => e.name)).toEqual(['plpgsql', 'pgcrypto']);
		expect(groups.waiting.map((e) => e.name)).toEqual(['vector']);
		expect(groups.missing.map((e) => e.name)).toEqual(['uuid-ossp']);
	});

	it('leaves out zero counts and counts users without a password', () => {
		expect(countEntries({ anonymous: 2, deleted: 0, no_email: 3 })).toEqual([
			['no_email', 3],
			['anonymous', 2]
		]);
		expect(withoutPassword(report.auth!)).toBe(3);
	});

	it('says what the cutover will write and reads what it wrote', () => {
		expect(cutoverPlan(report)).toEqual({
			tables: 3,
			rows: 14,
			users: 8,
			variables: 1,
			domains: 1
		});
		expect(cutoverPlan({ vercel: report.vercel })).toMatchObject({ tables: null, users: null });
		expect(
			cutoverSteps({
				cutover: {
					database: { tables: 3, rows: 14, failed: 0 },
					users: { inserted: 7, existing: 1 },
					domains: { added: ['x.example.com', 4] }
				} as never
			})
		).toEqual({
			database: { tables: 3, rows: 14, failed: 0 },
			users: { inserted: 7, existing: 1 },
			domains: { added: ['x.example.com'] }
		});
		expect(
			cutoverSteps({ cutover: { taken_back: { accounts: 6, still_here: 1 } } as never })
		).toEqual({ taken_back: { accounts: 6, still_here: 1 } });
	});
});

describe('what is closed here', () => {
	beforeEach(() => overwriteGetLocale(() => 'en'));

	const rls: Rls = {
		lost: { tables: 2, functions: 1, server: 1 },
		closed: [
			{
				schema: 'public',
				name: 'notes',
				kind: 'table',
				reason: 'rls_off',
				anon: ['select'],
				authenticated: ['select', 'insert'],
				open_with: 'ALTER TABLE public.notes ENABLE ROW LEVEL SECURITY'
			}
		],
		waiting: [{ schema: 'public', name: 'orders', needs: ['public.is_staff(uuid)'] }],
		functions: [
			{ schema: 'public', name: 'is_staff', signature: 'uuid', state: 'off', used_by: [] },
			{ schema: 'public', name: 'total', signature: '', state: 'on', used_by: ['public.orders'] }
		],
		server: [
			{
				name: 'public.sums',
				kind: 'materialized_view',
				reason: 'kind_not_supported',
				privileges: ['select']
			}
		],
		policies: [
			{ schema: 'public', table: 'notes', name: 'a', status: 'created' },
			{ schema: 'public', table: 'notes', name: 'b', status: 'failed', error: 'x' },
			{ schema: 'public', table: 'notes', name: 'c', status: 'not_needed' }
		]
	};

	it('lists what visitors lost, who could do what there, and the statement that opens it', () => {
		const rows = closedToVisitors(rls);
		expect(rows.map((row) => row.name)).toEqual([
			'public.notes',
			'public.orders',
			'public.is_staff(uuid)'
		]);
		expect(rows[0]).toMatchObject({
			could: 'anon: select · authenticated: select, insert',
			sql: 'ALTER TABLE public.notes ENABLE ROW LEVEL SECURITY'
		});
		expect(rows[1].why).toContain('public.is_staff(uuid)');
		expect(rows[1].sql).toBeUndefined();
		// A reason newer than this dashboard is shown as it came.
		const newer = { ...rls, closed: [{ ...rls.closed![0], reason: 'something_new' as never }] };
		expect(closedToVisitors(newer)[0].why).toBe('something_new');
		expect(closedToVisitors({})).toEqual([]);
	});

	it('lists what the app’s own server lost apart from it, and failed policies first', () => {
		expect(closedToServer(rls)).toEqual([
			{ name: 'public.sums', could: 'select', why: 'Not supported' }
		]);
		const groups = policyGroups(rls);
		expect(groups.failed.map((p) => p.name)).toEqual(['b']);
		expect(groups.rest.map((p) => p.name)).toEqual(['a', 'c']);
	});

	it('says why something that came does not work', () => {
		expect(unmetWhy({ kind: 'auth_trigger', name: 't', names: ['auth.users'] })).toContain(
			'user.created'
		);
		expect(unmetWhy({ kind: 'function', name: 'f()', names: ['vault.a', 'net.b'] })).toContain(
			'vault.a, net.b'
		);
	});
});

describe('start form', () => {
	it('accepts a Supabase connection string and sends only the sources chosen', () => {
		expect(checkStart(input())).toEqual({});
		expect(startBody(input({ caCertificate: '  ' }))).toEqual({
			supabase: { database_url: URL },
			request_cutover: false
		});
		const both = input({ vercel: true, token: 'tok_12345678', project: 'my-app', teamId: '' });
		expect(checkStart(both)).toEqual({});
		expect(startBody(both).vercel).toEqual({ token: 'tok_12345678', project: 'my-app' });
	});

	it('refuses connection strings that cannot work, without repeating them', () => {
		const bad = [
			'',
			'mysql://u:p@h/db',
			'postgresql://postgres@db.example.com/postgres',
			`postgresql://:${SECRET}@db.example.com/postgres`,
			`postgresql://postgres:${SECRET}@/postgres`,
			`postgresql://postgres:${SECRET}@db.example.com/postgres?sslmode=prefer`,
			`postgresql://postgres:${SECRET}@db.example.com/${'x'.repeat(2000)}`
		];
		for (const url of bad) {
			const problem = databaseUrlProblem(url);
			expect(problem, url).toBeTruthy();
			expect(problem).not.toContain(SECRET);
		}
	});

	it('needs a source, a valid token and project, and a PEM certificate when one is given', () => {
		expect(checkStart(input({ supabase: false }))).toHaveProperty('sources');
		const errors = checkStart(
			input({ vercel: true, token: 'short', project: 'my app', teamId: 'team id' })
		);
		expect(Object.keys(errors).sort()).toEqual([
			'vercel.project',
			'vercel.team_id',
			'vercel.token'
		]);
		expect(JSON.stringify(errors)).not.toContain('short');
		expect(checkStart(input({ caCertificate: 'hello' }))).toHaveProperty([
			'supabase.ca_certificate'
		]);
	});
});
