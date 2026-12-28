import { overwriteGetLocale } from '#lib/paraglide/runtime.js';
import { beforeEach, describe, expect, it } from 'vitest';
import type { ImportReport, ImportState } from './api';
import { checkStart, databaseUrlProblem, startBody, type StartInput } from './form';
import {
	canCancel,
	checkDetail,
	closedToServer,
	closedToVisitors,
	comesAlong,
	comesWithLess,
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
	sessionsBehind,
	sourceEnded,
	sourceKept,
	staysBehind,
	STEPS,
	stepIndex,
	storageKey,
	tableTotals,
	unmetWhy,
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
		expect(errorText('source_invalid', true)).toContain('ask again without them');
		expect(errorText('source_invalid', false)).not.toContain('sessions');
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
		auth: { users: 10, importable: 8, with_password: 5, skipped: { duplicate_email: 2 } },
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

	it('leaves out zero counts, the largest first', () => {
		expect(countEntries({ duplicate_email: 2, deleted: 0, invalid_email: 3 })).toEqual([
			['invalid_email', 3],
			['duplicate_email', 2]
		]);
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
					domains: { added: ['x.example.com', 4] },
					sessions: { wanted: true, users: 3, written: 5, left: {} }
				} as never
			})
		).toEqual({
			database: { tables: 3, rows: 14, failed: 0 },
			users: { inserted: 7, existing: 1 },
			domains: { added: ['x.example.com'] },
			sessions: { wanted: true, written: 5 }
		});
		expect(
			cutoverSteps({ cutover: { taken_back: { accounts: 6, still_here: 1 } } as never })
		).toEqual({ taken_back: { accounts: 6, still_here: 1 } });
	});
});

describe('users and their sessions', () => {
	beforeEach(() => overwriteGetLocale(() => 'en'));

	const auth: NonNullable<ImportReport['auth']> = {
		users: 124,
		importable: 120,
		with_password: 108,
		logins: { google: 9, 'custom:okta': 2 },
		with_second_step: 14,
		second_step_left: 1,
		app_metadata_left: 2,
		phone_left: 0,
		unsupported_providers: { figma: 4 },
		skipped: { duplicate_phone: 1, newer_reason: 2 },
		address_taken: 3,
		sessions: { users: 96, importable: 140, left: { older: 2, too_many: 0 }, unread: false }
	};
	const lines = (rows: { count: number; text: string }[]) =>
		rows.map((row) => `${row.count} ${row.text}`);

	it('says who comes and with what, who comes with less, and who does not', () => {
		expect(lines(comesAlong(auth))).toEqual([
			'120 users',
			'108 with their password',
			'9 logins with Google',
			'2 logins with custom:okta',
			'13 with their second step',
			'140 sessions'
		]);
		const less = lines(comesWithLess(auth));
		expect(less).toHaveLength(3);
		expect(less[0]).toContain('2 closed until you open them');
		expect(less[1]).toContain('1 without password and logins');
		expect(less[2]).toBe('4 without their login with figma');
		// A reason newer than this dashboard is shown as it came.
		expect(lines(staysBehind(auth))).toEqual([
			'3 an account here has their address',
			'2 newer_reason',
			'1 same phone number as another user'
		]);
		expect(lines(sessionsBehind(auth))).toEqual(['2 not used since August 2022']);
		expect(comesWithLess({}).concat(staysBehind({}), sessionsBehind({}))).toEqual([]);
	});

	it('gives the app its line only where the browser would look under another name', () => {
		const host = (state: 'free' | 'set' | 'taken' | 'in_use') => ({
			...auth,
			api_host: { label: 'abcd', url: 'https://abcd.api.example.com', state }
		});
		expect(storageKey(host('free'))).toBeNull();
		expect(storageKey(host('set'))).toBeNull();
		expect(storageKey(host('taken'))).toBe("auth: { storageKey: 'sb-abcd-auth-token' }");
		expect(storageKey(host('in_use'))).toBe("auth: { storageKey: 'sb-abcd-auth-token' }");
		expect(storageKey(auth)).toContain("'sb-<ref>-auth-token'");
	});

	it('knows until when the source is read, and why that ended', () => {
		const looks = (kept: string | null) => ({
			cutover: {
				sessions: {
					wanted: true,
					users: 1,
					written: 1,
					left: {},
					looks: {
						source_kept_until: kept,
						source_erased_at: kept ? null : '2026-12-14T10:00:00Z',
						ended_by: kept ? null : ('admin' as const),
						silent_since: null,
						renewed: 0,
						ended: 0
					}
				}
			}
		});
		expect(sourceKept(looks('2026-12-14T10:00:00Z'))).toBe(true);
		expect(sourceKept(looks(null))).toBe(false);
		expect(sourceKept({})).toBe(false);
		expect(sourceEnded('source')).toContain('ten minutes');
		expect(sourceEnded('something_new')).toBe('something_new');
		expect(sourceEnded(null)).toBe('');
	});

	it('shows a long check by its first sentence', () => {
		const rest = `3 do not come: rows that name them belong to nobody (auth.uid()). ${'x'.repeat(120)}.`;
		expect(checkDetail(`120 of 124 users, 108 with a password. ${rest}`)).toEqual([
			'120 of 124 users, 108 with a password.',
			rest
		]);
		expect(checkDetail('5 tables match. 0 differ.')).toEqual(['5 tables match. 0 differ.', '']);
		expect(checkDetail()).toEqual(['', '']);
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
		expect(unmetWhy({ kind: 'realtime_off', name: 'p', names: ['public.a'] })).toContain(
			'changes in public.a'
		);
		expect(unmetWhy({ kind: 'realtime_off', name: 'realtime.messages', names: [] })).toContain(
			'nobody can join a private channel'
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
