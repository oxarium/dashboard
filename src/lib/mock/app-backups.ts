// The backups of the apps (contract app-backups.md), simulated: one whenever somebody asks and one
// before each update; a restore that fills new disks while the app goes on. What they hold is not
// simulated, only how it goes. The calls are in ./apps.
//
// Switches: sessionStorage['oxarium-mock-app-nights'] = '9' gives an app so many nights the first
// time its backups are looked at, of which the older ones do not have its database;
// ['oxarium-mock-app-backup-fails'] = '1' lets the next one fail and
// ['oxarium-mock-app-restore-fails'] = '1' the next restore.
import type { AppBackup, AppBackups, AppRestore } from '#lib/features/apps/backups.js';
import type { Deployment } from '#lib/features/compute/api.js';
import type { MockApp } from './apps';
import { uuid, type MockDb } from './db';
import { instanceOf } from './instance';
import { shop } from './sample';

const SEC = 1_000;
const DAY = 24 * 60 * 60 * SEC;
const WAIT = SEC;
const READ = 1.5 * SEC;
const STILL = SEC / 2;
const SEND = SEC;
/** How long a backup takes here, from the click on. */
export const BACKUP_MS = WAIT + READ + STILL + SEND;
/** The same for the disks of a restore, and for the way back: those disks are still there. */
export const RESTORE_MS = WAIT + 3 * SEC;
export const UNDO_MS = WAIT;

type Disk = { key: string; name: string; bytes: number };
type Databases = NonNullable<AppBackup['databases']>;
type Saved = {
	id: string;
	why: AppBackup['why'];
	deployment_id: string | null;
	/** When it was asked for (ms). */
	at: number;
	disks: Disk[];
	databases: Databases;
	new_bytes: number;
	whole: boolean;
	stood_still_ms: number;
	fails: string | null;
};
export type Restored = {
	backup_id: string | null;
	undo: boolean;
	deployment_id: string;
	disks: string[];
	databases: string[];
	at: number;
	takes: number;
	fails: string | null;
	/** The disks from before are there for a day. */
	back: boolean;
};
export type MockSaves = {
	/** The newest first. */
	rows: Saved[];
	stop_app: boolean;
	check: boolean;
	/** The disks that are not in the backups. */
	off: string[];
	/** The newest restore, and whether it can be taken back. */
	restore: Restored | null;
};

/** What a backup is of: an app, or the services of a project (./disks). */
export type Saving = Pick<MockApp, 'volumes' | 'databases' | 'saves'>;

const text = (key: string) =>
	typeof sessionStorage === 'undefined' ? null : sessionStorage.getItem(key);
/** A switch for one time. */
export const once = (key: string): boolean => {
	if (text(key) !== '1') return false;
	sessionStorage.removeItem(key);
	return true;
};

const iso = (at: number) => new Date(at).toISOString();
const sum = ({ disks, databases }: Pick<Saved, 'disks' | 'databases'>) =>
	[...disks, ...databases].reduce((all, one) => all + (one.bytes ?? 0), 0);
const files = (bytes: number) => Math.round(bytes / 24_576);
/** Tonight, or tomorrow night, at 02:14 where the browser is. */
function nightly(from: number): number {
	const at = new Date(from);
	at.setHours(2, 14, 0, 0);
	return at.getTime() > from ? at.getTime() : at.getTime() + DAY;
}

const inBackup = (app: Saving, saves: MockSaves): Disk[] =>
	app.volumes
		.filter((disk) => disk.in_use && !saves.off.includes(disk.id))
		.map((disk) => ({ key: disk.name, name: disk.name, bytes: disk.bytes_used ?? 0 }));
/** Those in the shared Postgres. What is saved of one is smaller than it is there: no indexes. */
const databasesOf = (app: Saving): Databases =>
	app.databases
		.filter((one) => one.shared)
		.map(({ service, bytes_used }) => ({
			service,
			bytes: Math.round((bytes_used ?? 0) * 0.4),
			disk_bytes: bytes_used ?? 0
		}));

/** The nights before somebody looked, as many as the switch says. */
function nights(app: Saving, saves: MockSaves, serving: string | null): Saved[] {
	const disks = inBackup(app, saves);
	const last = nightly(Date.now()) - DAY;
	return Array.from({ length: Number(text('oxarium-mock-app-nights') ?? 0) }, (_, i) => {
		const size = disks.map((disk) => ({
			...disk,
			bytes: Math.round(disk.bytes * (1 - i * 0.012))
		}));
		const first = i === Number(text('oxarium-mock-app-nights')) - 1;
		// The oldest are from before the version of now, and from before its server knew databases.
		const old = i >= 5;
		const has = { disks: size, databases: old ? [] : databasesOf(app) };
		return {
			id: uuid(),
			why: 'night',
			deployment_id: old ? uuid() : serving,
			at: last - i * DAY,
			...has,
			new_bytes: first ? sum(has) : Math.round(sum(has) * (0.004 + (i % 3) * 0.002)),
			whole: shop() || i !== 2,
			stood_still_ms: i === 5 && !shop() ? 2_600 : 310,
			fails: i === 1 && !shop() ? 'storage_unreachable' : null
		};
	});
}

export function savesOf(app: Saving, serving: string | null): MockSaves {
	if (!app.saves) {
		app.saves = { rows: [], stop_app: false, check: true, off: [], restore: null };
		app.saves.rows = nights(app, app.saves, serving);
	}
	return app.saves;
}

/** Begins one, unless there is nothing to back up. */
export function save(
	app: Saving,
	why: AppBackup['why'],
	serving: string | null
): Saved | undefined {
	const saves = savesOf(app, serving);
	const has = { disks: inBackup(app, saves), databases: databasesOf(app) };
	if (has.disks.length === 0 && has.databases.length === 0) return undefined;
	const all = sum(has);
	const row: Saved = {
		id: uuid(),
		why,
		deployment_id: serving,
		at: Date.now(),
		...has,
		new_bytes: saves.rows.some((one) => !one.fails) ? Math.round(all * 0.007) : all,
		whole: true,
		stood_still_ms: saves.stop_app ? 8_200 : 310,
		fails: once('oxarium-mock-app-backup-fails') ? 'storage_unreachable' : null
	};
	saves.rows.unshift(row);
	return row;
}

export const backupView = (row: Saved): AppBackup => {
	const age = Date.now() - row.at;
	const all = sum(row);
	const state =
		age < WAIT ? 'waiting' : age < BACKUP_MS ? 'running' : row.fails ? 'failed' : 'done';
	const done = state === 'done';
	const read = Math.min(1, (age - WAIT) / READ);
	const sent = Math.max(0, Math.min(1, (age - WAIT - READ - STILL) / SEND));
	return {
		id: row.id,
		why: row.why,
		state,
		deployment_id: row.deployment_id,
		created_at: iso(row.at),
		started_at: state === 'waiting' ? null : iso(row.at + WAIT),
		finished_at: done || state === 'failed' ? iso(row.at + BACKUP_MS) : null,
		moment: done ? iso(row.at + WAIT + READ + STILL) : null,
		whole: done ? row.whole : null,
		stood_still_ms: done ? row.stood_still_ms : null,
		disks: done
			? row.disks.map((one) => ({
					...one,
					files: files(one.bytes),
					disk_bytes: one.bytes,
					left_out: 0
				}))
			: null,
		databases: done ? row.databases : null,
		files: done ? files(all) : null,
		bytes: done ? all : null,
		new_bytes: done ? row.new_bytes : null,
		progress:
			state !== 'running'
				? null
				: read < 1
					? { phase: 'reading', done_bytes: Math.round(all * read), bytes: all }
					: sent === 0
						? { phase: 'standing_still', done_bytes: all, bytes: all }
						: {
								phase: 'sending',
								done_bytes: Math.round(row.new_bytes * sent),
								bytes: row.new_bytes
							},
		delete_after: null,
		problem: state === 'failed' ? row.fails : null,
		problem_detail: state === 'failed' ? 'the backup storage, packs/0193: timed out' : null
	};
};

/** The newest restore as its deployment goes: the disks first, then the app's start. */
export function restoreView(saves: MockSaves, deployments: Deployment[]): AppRestore | null {
	const one = saves.restore;
	if (!one) return null;
	const age = Date.now() - one.at;
	const status = deployments.find((each) => each.id === one.deployment_id)?.status;
	const state =
		status === 'canceled' || status === 'failed'
			? 'failed'
			: status === 'ready'
				? 'done'
				: age < WAIT
					? 'waiting'
					: age < one.takes
						? 'running'
						: 'filled';
	const row = saves.rows.find((each) => each.id === one.backup_id);
	const all = row ? sum(row) : 0;
	return {
		backup_id: row?.id ?? null,
		undo: one.undo,
		state,
		deployment_id: one.deployment_id,
		disks: one.disks,
		databases: one.databases,
		created_at: iso(one.at),
		finished_at:
			state === 'done' || state === 'failed'
				? (deployments.find((each) => each.id === one.deployment_id)?.finished_at ?? iso(one.at))
				: null,
		progress:
			state === 'running'
				? {
						phase: 'restoring',
						done_bytes: Math.round((all * (age - WAIT)) / (one.takes - WAIT)),
						bytes: all
					}
				: null,
		problem: status === 'canceled' ? 'canceled' : state === 'failed' ? one.fails : null,
		problem_detail: null
	};
}

export function backupsPage(
	db: MockDb,
	app: Saving,
	deployments: Deployment[],
	serving: string | null,
	/** The disks went with their server, and nothing brings them back by itself. */
	gone: boolean
): AppBackups {
	const saves = savesOf(app, serving);
	const data = saves.rows.map(backupView);
	const restore = restoreView(saves, deployments);
	const place = instanceOf(db);
	const disks = app.volumes.filter((disk) => disk.in_use);
	const databases = databasesOf(app);
	const reason =
		!place.storage && !place.on_server
			? 'no_storage'
			: disks.length === 0 && databases.length === 0
				? 'no_disks'
				: gone
					? 'disks_lost'
					: null;
	const newest = data.find((one) => one.state === 'done' && one.whole);
	const checked = data.length >= 9 ? (newest?.bytes ?? null) : null;
	return {
		data,
		reason,
		next_at: reason ? null : iso(nightly(Date.now())),
		key_saved: true,
		bytes_stored: data.reduce((all, one) => all + (one.new_bytes ?? 0), 0),
		on_this_server: Boolean(place.on_server) && !place.storage,
		check: {
			on: saves.check,
			last_at: checked === null ? null : iso(Date.now() - 3 * DAY),
			ok: checked === null ? null : true,
			bytes: checked
		},
		stop_app: saves.stop_app,
		disks: disks.map((disk) => ({
			id: disk.id,
			key: disk.name,
			name: disk.name,
			backed_up: !saves.off.includes(disk.id)
		})),
		databases: databases.map(({ service }) => ({ service, backed_up: true, reason: null })),
		restore,
		undo_until:
			restore?.state === 'done' && saves.restore?.back && restore.finished_at
				? iso(Date.parse(restore.finished_at) + DAY)
				: null
	};
}
