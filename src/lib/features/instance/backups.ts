// The installation's own backup (self-host.md "The platform's own backup, and a lost server"):
// operators of a self-hosted server only. The console starts no backup, since only the server's
// one-shot unit can read the recovery key; it shows the state, the attempts and the key's id.
import { proposalApi, unwrap } from '#lib/api/client.js';
import { queryOptions } from '@tanstack/svelte-query';
import type { InstanceSetting } from './settings';

export type BackupState = 'ok' | 'late' | 'none' | 'off' | 'superseded';
export type InstanceBackup = {
	id: string;
	trigger: 'timer' | 'now' | 'file';
	started_at: string;
	/** null: under way, or it ended with the server. */
	finished_at: string | null;
	/** Its name in the bucket: null when it failed, and for one that is kept as a file here. */
	object: string | null;
	bytes: number | null;
	error: string | null;
};
export type InstanceBackups = {
	state: BackupState;
	last_good: InstanceBackup | null;
	recovery_key: { id: string | null; confirmed_at: string | null; confirmed_by: string | null };
	/** This server was made from a backup. */
	recovered: { at: string; backup_at: string } | null;
	superseded: { since: string } | null;
	/** The newest attempts first, at most 50. */
	data: InstanceBackup[];
};

export const instanceKeys = {
	backups: ['instance', 'backups'] as const,
	signIn: ['instance', 'sign-in'] as const,
	release: ['instance', 'release'] as const,
	setting: (group: string) => ['instance', 'settings', group] as const
};

export const backupsQuery = () =>
	queryOptions({
		queryKey: instanceKeys.backups,
		queryFn: async () => (await unwrap(proposalApi.GET('/v1/instance/backups'))) as InstanceBackups,
		// The timer runs every 10 minutes: a page left open follows it.
		refetchInterval: 60_000
	});

/** An operator says the key is kept in a safe place (recent sign-in; audited). */
export const confirmRecoveryKey = (keyId: string) =>
	unwrap(
		proposalApi.POST('/v1/instance/backups/recovery-key/confirm', { body: { key_id: keyId } })
	);

export type BackupAttempt = 'running' | 'ok' | 'failed' | 'lost';
/** How an attempt ended: well, with an error, still under way, or cut off with the server. */
export function attemptOf(backup: InstanceBackup, newest: boolean): BackupAttempt {
	if (backup.error) return 'failed';
	if (backup.finished_at === null) return newest ? 'running' : 'lost';
	return 'ok';
}

/** The key is there and nobody said yet that it is kept safe. */
export const keyUnconfirmed = (backups: InstanceBackups): boolean =>
	backups.recovery_key.id !== null && backups.recovery_key.confirmed_at === null;

/**
 * What the Today page asks an operator about, at most one line: the server that was replaced
 * first, then a late backup, then a key nobody confirmed. On the server's own disk the key lies
 * beside what it opens: it is asked about once a bucket holds the backups.
 */
export type BackupNeed = 'superseded' | 'late' | 'key';
export function backupNeed(
	backups: InstanceBackups | undefined,
	/** Where they go (`storageQuery`); undefined until the server said so. */
	source: InstanceSetting['source'] | undefined
): BackupNeed | null {
	if (!backups) return null;
	if (backups.state === 'superseded') return 'superseded';
	if (backups.state === 'late') return 'late';
	if (keyUnconfirmed(backups) && source && source !== 'server') return 'key';
	return null;
}

export const RECOVERY_KEY_COMMAND = 'sudo oxarium-install recovery-key';
