import { overwriteGetLocale } from '#lib/paraglide/runtime.js';
import { beforeEach, describe, expect, it } from 'vitest';
import {
	backupTrouble,
	comingBack,
	disksLost,
	problemText,
	restoreText,
	restoreUnderWay,
	stoodStill,
	wayText,
	type AppBackup,
	type AppBackups,
	type AppRestore
} from './backups';

const GIB = 1024 ** 3;

const backup = (over: Partial<AppBackup> = {}): AppBackup => ({
	id: 'b1',
	why: 'night',
	state: 'done',
	deployment_id: 'd1',
	created_at: '2026-12-27T02:14:00Z',
	started_at: '2026-12-27T02:14:00Z',
	finished_at: '2026-12-27T02:15:00Z',
	moment: '2026-12-27T02:14:30Z',
	whole: true,
	stood_still_ms: 310,
	disks: [],
	databases: [],
	files: 10,
	bytes: GIB,
	new_bytes: 1024,
	progress: null,
	delete_after: null,
	problem: null,
	problem_detail: null,
	...over
});
const restore = (over: Partial<AppRestore> = {}): AppRestore => ({
	backup_id: 'b1',
	undo: false,
	state: 'running',
	deployment_id: 'd2',
	disks: ['html'],
	databases: [],
	created_at: '2026-12-27T03:00:00Z',
	finished_at: null,
	progress: null,
	problem: null,
	problem_detail: null,
	...over
});
const page = (over: Partial<AppBackups> = {}): AppBackups => ({
	data: [],
	reason: null,
	next_at: null,
	key_saved: true,
	bytes_stored: 0,
	on_this_server: false,
	check: { on: true, last_at: null, ok: null, bytes: null },
	stop_app: false,
	disks: [],
	databases: [],
	restore: null,
	undo_until: null,
	...over
});
const failed = backup({ state: 'failed', problem: 'storage_unreachable', whole: null });

beforeEach(() => overwriteGetLocale(() => 'en'));

describe('how far a backup or a restore is', () => {
	it('waits, then counts, in the numbers of the language', () => {
		expect(wayText(backup({ state: 'waiting' }))).toBe('Waiting for its server');
		const progress = { phase: 'reading' as const, done_bytes: 1.5 * GIB, bytes: 4 * GIB };
		expect(wayText(backup({ state: 'running', progress }))).toBe('Reading, 1.5 GiB of 4 GiB');
		overwriteGetLocale(() => 'id');
		expect(wayText(backup({ state: 'running', progress }))).toBe('Membaca, 1,5 GiB dari 4 GiB');
	});
	it('counts nothing where there is nothing to count', () => {
		const progress = { phase: 'deleting' as const, done_bytes: 0, bytes: 0 };
		expect(wayText(backup({ state: 'running', progress }))).toBe('Clearing old ones');
	});
	it('says that the app starts, once its disks are filled', () => {
		expect(restoreText(restore({ state: 'filled' }))).toBe('Starting the app');
		const progress = { phase: 'restoring' as const, done_bytes: 1_048_576, bytes: 4_194_304 };
		expect(restoreText(restore({ state: 'running', progress }))).toBe('1 MiB of 4 MiB');
		expect(restoreUnderWay(page({ restore: restore({ state: 'filled' }) }))).not.toBeNull();
		for (const state of ['done', 'failed'] as const)
			expect(restoreUnderWay(page({ restore: restore({ state }) })), state).toBeNull();
	});
	it('mentions that the app paused only when somebody may have noticed', () => {
		expect(stoodStill(backup({ stood_still_ms: 310 }))).toBeNull();
		expect(stoodStill(backup({ stood_still_ms: null }))).toBeNull();
		expect(stoodStill(backup({ stood_still_ms: 2_640 }))).toBe('The app paused for 2.6 s');
	});
});

describe('what is wrong with the backups', () => {
	it('is nothing, the newest attempt, or damage before all else', () => {
		expect(backupTrouble(page())).toBeNull();
		expect(backupTrouble(page({ data: [failed, backup()] }))).toBe('The storage did not answer.');
		// A newer one that went well makes up for it, one on its way does not yet.
		expect(backupTrouble(page({ data: [backup(), failed] }))).toBeNull();
		expect(backupTrouble(page({ data: [backup({ state: 'running' }), failed] }))).not.toBeNull();
		const check = { on: true, last_at: '2026-12-01T00:00:00Z', ok: false, bytes: GIB };
		expect(backupTrouble(page({ check }))).toBe(
			'The newest backup is damaged. A new one is being made.'
		);
	});
	it('has words of its own for each word of the server', () => {
		const words = [
			'no_room',
			'storage_refused',
			'storage_unreachable',
			'disk',
			'database',
			'damaged',
			'later_format',
			'wrong_key',
			'no_backup',
			'interrupted',
			'moved',
			'server_away',
			'server_gone',
			'too_late',
			'too_deep',
			'no_disks',
			'not_started',
			'superseded'
		];
		for (const locale of ['en', 'id'] as const) {
			overwriteGetLocale(() => locale);
			const general = problemText({ problem: 'unknown' });
			const said = words.map((problem) => problemText({ problem }));
			expect(new Set([general, ...said]).size, locale).toBe(words.length + 1);
			// One that comes with a later server, and none at all.
			expect(problemText({ problem: 'too_new_to_know' })).toBe(general);
			expect(problemText({ problem: null })).toBe(general);
		}
	});
});

describe('what a restore brings back', () => {
	const html = { id: '1', key: 'html', name: 'html', backed_up: true };
	const media = { id: '2', key: 'media', name: 'Pictures', backed_up: false };
	const service = (name: string) => ({ service: name, backed_up: true, reason: null });
	const files = [{ key: 'html', name: 'html' }];

	it('names the disks that it does not have as they are called now', () => {
		const now = { disks: [html, media], databases: [] };
		expect(comingBack(backup({ disks: files }), now)).toEqual({
			what: 'files',
			kept: ['Pictures'],
			databaseStays: false
		});
		expect(comingBack(backup({ disks: null }), now).kept).toEqual(['html', 'Pictures']);
	});
	it('says whether the database comes with the files', () => {
		const now = { disks: [html], databases: [service('db')] };
		const whole = backup({ disks: files, databases: [{ service: 'db' }] });
		const comes = { what: 'files and database', kept: [], databaseStays: false };
		expect(comingBack(whole, now)).toEqual(comes);
		const before = comingBack(backup({ disks: files }), now);
		expect(before).toEqual({ what: 'files', kept: [], databaseStays: true });
		// The app has one of its own by now, on a disk.
		const own = comingBack(whole, { ...now, databases: [] });
		expect(own).toEqual({ what: 'files', kept: [], databaseStays: false });
		overwriteGetLocale(() => 'id');
		expect(comingBack(whole, now).what).toBe('berkas dan database');
	});
	it('of an app without disks is the database, and of two databases names the one that stays', () => {
		const one = backup({ databases: [{ service: 'db' }] });
		expect(comingBack(one, { disks: [], databases: [service('db')] }).what).toBe('database');
		const two = { disks: [], databases: [service('db'), service('stats')] };
		expect(comingBack(one, two)).toEqual({
			what: 'database',
			kept: ['Database stats'],
			databaseStays: false
		});
	});
});

describe('the disks', () => {
	it('are lost when a service says so', () => {
		expect(disksLost(undefined)).toBe(false);
		expect(disksLost([{ status_message: null }, { status_message: 'image_lost' }])).toBe(false);
		expect(disksLost([{ status_message: null }, { status_message: 'disk_lost' }])).toBe(true);
	});
});
