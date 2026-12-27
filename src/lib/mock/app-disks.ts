// The calls about the disks of an app and their backups (contract app-backups.md): the same for a
// project that is an app (./apps), for one whose own services have disks (./disks) and for what was
// added to a project (./addons).
import type {
	AppBackup,
	AppBackups,
	BackupSettings,
	RestoreStarted
} from '#lib/features/apps/backups.js';
import type { Deployment } from '#lib/features/compute/api.js';
import {
	BACKUP_MS,
	backupsPage,
	backupView,
	once,
	RESTORE_MS,
	save,
	savesOf,
	UNDO_MS,
	type Restored,
	type Saving
} from './app-backups';
import type { Hold, MockCompute } from './compute';
import { fail, json, Problem, str, type Ctx } from './context';

export type Holder = {
	app: Saving;
	/** Its services and its deployments. */
	state: MockCompute;
	/** Starts it once more, when `hold` is over. */
	start: (hold: Hold) => Deployment;
	/** Writes a line about it into the audit log. */
	note: (action: string) => void;
};

export const servingOf = (state: MockCompute): string | null =>
	state.runtimes.find((one) => one.deployment_id)?.deployment_id ?? null;
/** The disks went with their server, and nothing brings them back by itself. */
export const lostIn = (state: MockCompute): boolean =>
	state.runtimes.some((one) => one.status_message === 'disk_lost');

/** Before an update anything is touched only when `why`'s backup is there. */
export function savedFirst(app: Saving, why: AppBackup['why'], state: MockCompute) {
	const saved = save(app, why, servingOf(state));
	const hold: Hold | undefined = saved && {
		until: Date.now() + BACKUP_MS,
		...(saved.fails
			? {
					fails: {
						message: 'backup_failed',
						detail: `${saved.fails}: the backup storage, packs/0193: timed out`
					}
				}
			: {})
	};
	return hold;
}

const pageOf = (ctx: Ctx, { app, state }: Holder): AppBackups =>
	backupsPage(ctx.db, app, state.deployments, servingOf(state), lostIn(state));

export const showBackups = (ctx: Ctx, holder: Holder): Response => json(200, pageOf(ctx, holder));

export function askForBackup(ctx: Ctx, holder: Holder): Response {
	const { data, reason } = pageOf(ctx, holder);
	if (data.some((one) => one.state === 'waiting' || one.state === 'running'))
		fail(409, 'backup_running');
	if (reason === 'no_storage') fail(501, 'not_supported');
	const row = save(holder.app, 'asked', servingOf(holder.state)) ?? fail(409, 'conflict');
	holder.note('app.backup_requested');
	return json(201, backupView(row));
}

export function changeBackups(ctx: Ctx, holder: Holder): Response {
	const saves = savesOf(holder.app, servingOf(holder.state));
	const { stop_app, check, disks } = ctx.body as BackupSettings;
	if (stop_app !== undefined) saves.stop_app = stop_app;
	if (check !== undefined) saves.check = check;
	for (const disk of disks ?? []) {
		saves.off = saves.off.filter((id) => id !== disk.id);
		if (!disk.backed_up) saves.off.push(disk.id);
	}
	holder.note('app.backup_settings_changed');
	return showBackups(ctx, holder);
}

/** Other disks: they are filled first, while it goes on with the ones it has. */
function swapDisks(
	{ app, state, start }: Holder,
	restore: Pick<Restored, 'backup_id' | 'undo' | 'disks' | 'databases' | 'takes'>
): RestoreStarted {
	if (state.deployments.some((one) => ['queued', 'planned', 'releasing'].includes(one.status)))
		fail(409, 'deployment_in_progress');
	const saves = savesOf(app, servingOf(state));
	const gone = lostIn(state);
	const fails = once('oxarium-mock-app-restore-fails') ? 'no_backup' : null;
	const { id } = start({
		until: Date.now() + restore.takes,
		images: false,
		...(fails
			? { fails: { message: 'restore_failed', detail: `${fails}: there is no such backup` } }
			: {})
	});
	const back = !restore.undo && !gone;
	saves.restore = { ...restore, deployment_id: id, at: Date.now(), fails, back };
	const kept = app.volumes
		.filter((disk) => disk.in_use && !restore.disks.includes(disk.name))
		.map((disk) => disk.name);
	const stay = app.databases
		.filter((one) => one.shared && !restore.databases.includes(one.service))
		.map((one) => one.service);
	return { deployment_id: id, kept_disks: kept, empty_disks: [], kept_databases: stay };
}

export function restoreBackup(ctx: Ctx, holder: Holder): Response {
	const id = str(ctx.body, 'backup_id');
	const { rows } = savesOf(holder.app, servingOf(holder.state));
	const row = rows.find((one) => one.id === id && backupView(one).state === 'done');
	if (!row)
		throw new Problem(422, 'validation_failed', [{ field: 'backup_id', code: 'not_found' }]);
	const started = swapDisks(holder, {
		backup_id: row.id,
		undo: false,
		disks: row.disks.map((disk) => disk.name),
		databases: row.databases.map((one) => one.service),
		takes: RESTORE_MS
	});
	holder.note('app.restore_started');
	return json(201, started);
}

export function undoRestore(ctx: Ctx, holder: Holder): Response {
	const page = pageOf(ctx, holder);
	if (!page.undo_until) fail(409, 'no_rollback_target');
	const started = swapDisks(holder, {
		backup_id: null,
		undo: true,
		disks: page.restore?.disks ?? [],
		databases: page.restore?.databases ?? [],
		takes: UNDO_MS
	});
	holder.note('app.restore_undone');
	return json(201, started);
}
