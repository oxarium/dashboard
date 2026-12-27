import { describe, expect, it } from 'vitest';
import {
	attemptOf,
	backupNeed,
	keyUnconfirmed,
	type InstanceBackup,
	type InstanceBackups
} from './backups';

const attempt = (over: Partial<InstanceBackup> = {}): InstanceBackup => ({
	id: 'b1',
	trigger: 'timer',
	started_at: '2026-12-24T07:00:00Z',
	finished_at: '2026-12-24T07:00:40Z',
	object: 'platform/2026-12-24T07-00-00Z.oxb',
	bytes: 48_200_000,
	error: null,
	...over
});
const backups = (over: Partial<InstanceBackups> = {}): InstanceBackups => ({
	state: 'ok',
	last_good: attempt(),
	recovery_key: { id: '3f9a0c1d2e4b5a6c', confirmed_at: null, confirmed_by: null },
	recovered: null,
	superseded: null,
	data: [attempt()],
	...over
});
const confirmed = {
	id: '3f9a0c1d2e4b5a6c',
	confirmed_at: '2026-12-20T09:00:00Z',
	confirmed_by: 'rani@example.com'
};

describe('attemptOf', () => {
	it('reads a file as done and an error as failed', () => {
		expect(attemptOf(attempt(), true)).toBe('ok');
		expect(attemptOf(attempt({ object: null, error: 'bucket refused the upload' }), true)).toBe(
			'failed'
		);
	});
	it('reads the file before an upgrade as done: it is in no bucket and has no name there', () => {
		expect(attemptOf(attempt({ trigger: 'file', object: null }), true)).toBe('ok');
		expect(attemptOf(attempt({ trigger: 'file', object: null, error: 'no room' }), true)).toBe(
			'failed'
		);
	});
	it('an open attempt runs when it is the newest, else it ended with the server', () => {
		const open = attempt({ finished_at: null, object: null, bytes: null });
		expect(attemptOf(open, true)).toBe('running');
		expect(attemptOf(open, false)).toBe('lost');
	});
});

describe('backupNeed', () => {
	it('asks nothing when the backup is fine and the key confirmed', () => {
		expect(backupNeed(backups({ recovery_key: confirmed }), 'api')).toBeNull();
		expect(backupNeed(undefined, 'api')).toBeNull();
	});
	it('asks about the key until somebody confirmed it', () => {
		expect(backupNeed(backups(), 'api')).toBe('key');
		expect(backupNeed(backups(), 'environment')).toBe('key');
	});
	it('asks about no key beside backups on the server itself, or before it knows where they are', () => {
		expect(backupNeed(backups(), 'server')).toBeNull();
		expect(backupNeed(backups(), undefined)).toBeNull();
		expect(backupNeed(backups({ state: 'late' }), 'server')).toBe('late');
	});
	it('a key that does not exist yet is not asked about', () => {
		const none = backups({
			state: 'off',
			last_good: null,
			data: [],
			recovery_key: { id: null, confirmed_at: null, confirmed_by: null }
		});
		expect(keyUnconfirmed(none)).toBe(false);
		expect(backupNeed(none, 'unset')).toBeNull();
	});
	it('a replaced server comes before a late backup, and both before the key', () => {
		expect(backupNeed(backups({ state: 'late' }), 'api')).toBe('late');
		expect(backupNeed(backups({ state: 'superseded', superseded: { since: 'x' } }), 'api')).toBe(
			'superseded'
		);
	});
	it('off and none are said on the page only', () => {
		expect(backupNeed(backups({ state: 'off', recovery_key: confirmed }), 'unset')).toBeNull();
		expect(backupNeed(backups({ state: 'none', recovery_key: confirmed }), 'api')).toBeNull();
	});
});
