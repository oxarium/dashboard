// What an app does besides serving: a newer version on its way and the backup before it, a restore,
// disks that went with a lost server. The same for a project that is an app and for what was added
// to a project, so both say it with the same lines (LifeRows.svelte).
import { queryClient } from '#lib/api/query-client.js';
import {
	canCancel,
	cancelDeployment,
	computeKeys,
	deploymentQuery,
	IN_FLIGHT,
	type DeploymentStatus,
	type ServiceRuntime
} from '#lib/features/compute/api.js';
import { createQuery } from '@tanstack/svelte-query';
import {
	backupsQuery,
	backupTrouble,
	disksLost,
	lastGood,
	restoreUnderWay,
	underWay,
	type DiskHolder
} from './backups';

type Of = {
	holder: DiskHolder;
	/** Something of it serves already: before that it is only being installed. */
	live: boolean;
	/** The newest deployment, while it is not the one that serves. */
	latest: {
		id: string;
		status: DeploymentStatus;
		/** `Deployment.status_message`, as whatever lists the deployment passes it on. */
		status_message: string | null;
	} | null;
	services: readonly ServiceRuntime[] | undefined;
	/** Asks for everything about it once more. */
	refresh: () => unknown;
};

/** Called while a component starts, as every query is. */
export function useLife(of: () => Of) {
	const live = $derived(of().live);
	const latest = $derived(of().latest);

	// While a newer version comes it says so itself, and until its images are there it can be called
	// off: nothing was stopped yet. Whatever lists `latest` may still be a few seconds behind.
	let started = $state<string | null>(null);
	const newest = $derived(
		!live ? null : latest && IN_FLIGHT.has(latest.status) ? latest.id : started
	);
	const next = createQuery(() => ({
		...deploymentQuery(newest ?? ''),
		enabled: newest !== null
	}));
	const coming = $derived(
		newest !== null && next.data && !IN_FLIGHT.has(next.data.status) ? null : newest
	);

	const stored = createQuery(() => ({ ...backupsQuery(of().holder), enabled: live }));
	const backups = $derived(live ? (stored.data ?? null) : null);
	const restoring = $derived(backups ? restoreUnderWay(backups) : null);
	const lost = $derived(live && !restoring && !coming && disksLost(of().services));
	// A restore is a deployment too, and says so itself.
	const newer = $derived(
		coming !== null && !stored.isPending && coming !== backups?.restore?.deployment_id
	);
	const unsaved = $derived(
		live &&
			!coming &&
			!lost &&
			latest?.status === 'failed' &&
			latest.status_message === 'backup_failed'
	);

	// An install, an update or a restore is over: the disks, the addresses and the services are
	// asked for once more.
	let before: boolean | undefined;
	$effect(() => {
		const now = !live || coming !== null || restoring !== null;
		if (before && !now) void of().refresh();
		before = now;
	});

	return {
		/** The deployment on its way, of an update or of a restore. */
		get coming() {
			return coming;
		},
		/** A newer version is on its way. */
		get newer() {
			return newer;
		},
		/** Its images that are not here yet. */
		get awaited() {
			return coming ? (next.data?.awaited_images ?? null) : null;
		},
		/** Before anything of an update is touched the disks are backed up. */
		get saving() {
			return newer ? backups?.data.find((one) => one.why === 'update' && underWay(one)) : undefined;
		},
		get cancelable() {
			return next.data !== undefined && canCancel(next.data);
		},
		get backups() {
			return backups;
		},
		/** A server that is older than the console backs up no disks. */
		get neverBackedUp() {
			return live && stored.data === null;
		},
		get restoring() {
			return restoring;
		},
		/** The disks went with a lost server, and nothing brings them back by itself. */
		get lost() {
			return lost;
		},
		/** The backup before the last update failed, so nothing of it was done. */
		get unsaved() {
			return unsaved;
		},
		/** The last backup before an update that has an end. */
		get lastTry() {
			return backups?.data.find((one) => one.why === 'update' && !underWay(one));
		},
		get good() {
			return backups ? lastGood(backups) : undefined;
		},
		/** What is wrong with the backups; an update that failed for it says so itself. */
		get trouble() {
			return backups && !unsaved ? backupTrouble(backups) : null;
		},
		async update(change: Parameters<DiskHolder['update']>[0] = {}) {
			started = await of().holder.update(change);
			await of().refresh();
		},
		async cancel() {
			if (!coming) return;
			try {
				const { id } = await cancelDeployment(coming);
				await queryClient.invalidateQueries({ queryKey: computeKeys.deployment(id) });
			} finally {
				await of().refresh();
			}
		}
	};
}
export type Life = ReturnType<typeof useLife>;
