// The backups of an app (contract app-backups.md), its disks and its database in the shared Postgres:
// one each night, one before each update and one whenever somebody asks. A restore fills new ones
// while the app goes on, then restarts it with them; the ones before stay for a day.
import { draftApi, unwrap, unwrapWithStatus } from '#lib/api/client.js';
import { addErrorCopy, ApiError, describeError, hasCode } from '#lib/api/errors.js';
import type { components } from '#lib/api/schema-draft.js';
import { queryClient } from '#lib/api/query-client.js';
import { restartEmpty, type ServiceRuntime } from '#lib/features/compute/api.js';
import { createDeployment } from '#lib/features/compute/definitions-api.js';
import { bytes } from '#lib/features/fleet/units.js';
import { formatNumber, listOf } from '#lib/i18n/format.js';
import { m } from '#lib/paraglide/messages.js';
import { queryOptions } from '@tanstack/svelte-query';
import { appKeys, projectAppQuery, updateApp } from './api';

type S = components['schemas'];
export type AppBackups = S['AppBackups'];
export type AppBackup = S['AppBackup'];
export type AppRestore = NonNullable<AppBackups['restore']>;
export type DisksProgress = S['DisksProgress'];

addErrorCopy({
	backup_running: m.error_backup_running,
	disks_lost: m.error_disks_lost
});

/** On its way: it waits for its server, or its server works on it. */
export const underWay = (one: Pick<AppBackup, 'state'> | Pick<AppRestore, 'state'>): boolean =>
	one.state === 'waiting' || one.state === 'running' || one.state === 'filled';

export const backupUnderWay = (backups: AppBackups): AppBackup | undefined =>
	backups.data.find(underWay);
export const restoreUnderWay = (backups: AppBackups): AppRestore | null =>
	backups.restore && underWay(backups.restore) ? backups.restore : null;

/** The disks went with a lost server: the app waits for them, or for somebody's word. */
export const disksLost = (
	services: readonly Pick<ServiceRuntime, 'status_message'>[] | undefined
): boolean => services?.some((one) => one.status_message === 'disk_lost') ?? false;

export type BackupSettings = {
	stop_app?: boolean;
	check?: boolean;
	disks?: { id: string; backed_up: boolean }[];
};
/** `then`: with the version of the app that ran at that time, because old files want the old images. */
export type RestoreVersion = 'then' | 'now';
export type RestoreStarted = S['AppRestoreStarted'];

type Answer = Promise<{ data?: unknown; error?: unknown; response: Response }>;
/** What was asked for, or null while it waits for somebody's approval. */
export async function asked<T>(call: Answer): Promise<T | null> {
	const { status, data } = await unwrapWithStatus(call);
	return status === 202 ? null : (data as T);
}

/**
 * What has disks and versions of its own, and so one page of backups and one way to update,
 * restore and begin anew: a project that is an app (`appDisks`), one whose own services have disks
 * (`ownDisks`), and what was added to a project from the catalogue (`addonDisks`).
 */
export type DiskHolder = {
	/** Under which its backups are kept in the cache. */
	key: readonly string[];
	list: () => Promise<AppBackups>;
	backUp: () => Promise<AppBackup | null>;
	change: (settings: BackupSettings) => Promise<AppBackups | null>;
	restore: (backupId: string, version: RestoreVersion) => Promise<RestoreStarted | null>;
	/** Back to the disks and the version from before the last restore. */
	undo: () => Promise<RestoreStarted | null>;
	/** The newest version, or the same one once more. Gives the deployment that starts it. */
	update: (change: { without_backup?: boolean; empty_disks?: boolean }) => Promise<string | null>;
	/** What it means to begin with empty disks, where that is not an app that is set up anew. */
	emptyText?: () => string;
};

export function appDisks(projectId: string, environmentId: string): DiskHolder {
	const path = { params: { path: { project_id: projectId } } };
	const backups = '/v1/projects/{project_id}/app/backups';
	const restore = '/v1/projects/{project_id}/app/restore';
	return {
		key: appKeys.backups(projectId),
		list: () => unwrap(draftApi.GET(backups, path)),
		backUp: () => asked(draftApi.POST(backups, path)),
		change: (settings) => asked(draftApi.PATCH(backups, { ...path, body: settings })),
		restore: (backupId, version) =>
			asked(draftApi.POST(restore, { ...path, body: { backup_id: backupId, version } })),
		undo: () => asked(draftApi.DELETE(restore, path)),
		update: async (change) => {
			// What a repository's compose file lists is built anew from there.
			const { file } = await queryClient.ensureQueryData(projectAppQuery(projectId));
			return file
				? (await createDeployment(environmentId, { type: 'git' }, change)).id
				: updateApp(projectId, change);
		}
	};
}

/**
 * The disks of a project's own services, with the same calls. New versions of these come from its
 * code: here they only begin anew.
 */
export const ownDisks = (projectId: string, environmentId: string): DiskHolder => ({
	...appDisks(projectId, environmentId),
	update: async () => {
		await restartEmpty(environmentId);
		return null;
	},
	emptyText: m.disks_empty_text
});

/** null: a server that does not back up the disks of apps yet. */
export const backupsQuery = (holder: DiskHolder) =>
	queryOptions({
		queryKey: holder.key,
		queryFn: async (): Promise<AppBackups | null> => {
			try {
				return await holder.list();
			} catch (error) {
				if (hasCode(error, 'not_found')) return null;
				throw error;
			}
		},
		refetchInterval: ({ state: { data } }) =>
			data && (backupUnderWay(data) || restoreUnderWay(data)) ? 2_000 : false
	});

/** Why a restore was refused, in the words of what somebody chose in its dialog. */
export function restoreProblem(error: unknown): string {
	if (hasCode(error, 'no_rollback_target')) return m.app_restore_no_version();
	const room = error instanceof ApiError ? error.fields.backup_id : undefined;
	return room ?? describeError(error);
}

/** The newest that can be brought back. */
export const lastGood = (backups: AppBackups): AppBackup | undefined =>
	backups.data.find((one) => one.state === 'done');

/**
 * What is wrong with the backups of an app, at most one thing: something in them is damaged, or
 * the newest attempt failed. null: nothing.
 */
export function backupTrouble(backups: AppBackups): string | null {
	if (backups.check.ok === false) return m.app_backup_damaged();
	const ended = backups.data.find((one) => !underWay(one));
	return ended?.state === 'failed' ? problemText(ended) : null;
}

export const WHY: Record<AppBackup['why'], () => string> = {
	night: m.app_backup_why_night,
	update: m.app_backup_why_update,
	asked: m.app_backup_why_asked
};

const PROBLEM: Record<string, () => string> = {
	no_room: m.app_backup_problem_no_room,
	storage_refused: m.app_backup_problem_storage_refused,
	storage_unreachable: m.app_backup_problem_storage_unreachable,
	disk: m.app_backup_problem_disk,
	database: m.app_backup_problem_database,
	damaged: m.app_backup_problem_damaged,
	later_format: m.app_backup_problem_later_format,
	wrong_key: m.app_backup_problem_wrong_key,
	no_backup: m.app_backup_problem_no_backup,
	interrupted: m.app_backup_problem_interrupted,
	moved: m.app_backup_problem_moved,
	server_away: m.app_backup_problem_server_away,
	server_gone: m.app_backup_problem_server_gone,
	too_late: m.app_backup_problem_too_late,
	too_deep: m.app_backup_problem_too_deep,
	no_disks: m.app_backup_problem_no_disks,
	not_started: m.app_backup_problem_not_started,
	superseded: m.app_backup_problem_superseded
};
/** Why it failed. What nobody should ever see has one sentence for all; the server's own words are
 * beside it (`problem_detail`). */
export const problemText = ({ problem }: Pick<AppBackup, 'problem'>): string =>
	(problem ? PROBLEM[problem]?.() : undefined) ?? m.app_backup_problem_unknown();

const PHASE: Record<DisksProgress['phase'], () => string> = {
	reading: m.app_backup_phase_reading,
	standing_still: m.app_backup_phase_standing_still,
	sending: m.app_backup_phase_sending,
	deleting: m.app_backup_phase_deleting,
	restoring: m.app_backup_phase_restoring,
	checking: m.app_backup_phase_checking
};
/** "Reading, 1.2 GiB of 4 GiB". Nothing is counted while the old ones are cleared away. */
export const progressText = ({ phase, done_bytes, bytes: all }: DisksProgress): string =>
	all > 0
		? m.app_backup_progress({ phase: PHASE[phase](), done: bytes(done_bytes), all: bytes(all) })
		: PHASE[phase]();
/** What stands behind a backup or a restore that is on its way. */
export const wayText = (one: Pick<AppBackup, 'progress'>): string =>
	one.progress ? progressText(one.progress) : m.app_backup_waiting();

/** The same of a restore, whose first word stands before it already. */
export const restoreText = (one: Pick<AppRestore, 'state' | 'progress'>): string =>
	one.state === 'filled'
		? m.app_restore_starting()
		: one.progress?.phase === 'restoring' && one.progress.bytes > 0
			? m.app_restore_progress({
					done: bytes(one.progress.done_bytes),
					all: bytes(one.progress.bytes)
				})
			: wayText(one);

/** So long that somebody may have noticed it; shorter is not worth a word. */
const NOTICED_MS = 1_000;
export const stoodStill = ({ stood_still_ms }: Pick<AppBackup, 'stood_still_ms'>): string | null =>
	stood_still_ms !== null && stood_still_ms >= NOTICED_MS
		? m.app_backup_stood_still({ seconds: formatNumber(Math.round(stood_still_ms / 100) / 10) })
		: null;

/** What the app has at this moment. */
export type AppData = Pick<AppBackups, 'disks' | 'databases'>;
/** What a restore does with it. */
export type Coming = {
	/** What it brings, in words: "files and database". "data" of an app that has no database in the
	 * shared Postgres, because one of its own lies on a disk with the rest. */
	what: string;
	/** What the backup does not have, by its name: it stays as it is. */
	kept: string[];
	/** The app has a database, and there is none in the backup. */
	databaseStays: boolean;
};

export function comingBack(backup: Pick<AppBackup, 'disks' | 'databases'>, now: AppData): Coming {
	const disks = now.disks.filter((disk) => !backup.disks?.some((one) => one.key === disk.key));
	const databases = now.databases.filter(
		({ service }) => !backup.databases?.some((one) => one.service === service)
	);
	const comes = databases.length < now.databases.length;
	const files = !comes || Boolean(backup.disks?.length);
	return {
		what:
			now.databases.length === 0
				? m.app_restore_data()
				: listOf([
						...(files ? [m.app_restore_files()] : []),
						...(comes ? [m.app_restore_a_database()] : [])
					]),
		// One sentence says it when there is nothing of a database in it, whatever its name.
		kept: [
			...disks.map((disk) => disk.name),
			...(comes ? databases.map((one) => m.app_backup_database({ name: one.service })) : [])
		],
		databaseStays: !comes && databases.length > 0
	};
}
