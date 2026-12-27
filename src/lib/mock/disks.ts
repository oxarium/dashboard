// The disks of a project's own services (contract compute.md, "Disks"), simulated: a folder in the
// settings of a service is a disk once a deployment with it is live, and one that is gone from the
// settings stays until somebody deletes it. Their backups go as those of an app (./app-disks), and
// the switch `oxarium-mock-app-disks-lost` of ./apps loses them too.
import type { Disk } from '#lib/features/compute/disks.js';
import type { Saving } from './app-backups';
import type { MockCompute } from './compute';
import { now } from './context';
import { uuid } from './db';

export type MockDisk = Omit<Disk, 'backed_up'> & { environment_id: string };

const NAME = /^[a-z][a-z0-9-]{0,19}$/;
/** The code's own folder, and those of the system. What lies deeper is allowed, */
const TAKEN = /^\/(app|bin|boot|dev|etc|lib|lib32|lib64|proc|root|run|sbin|sys|tmp|usr|var)?$/;
/** but not in these. */
const CLOSED = /^\/(dev|proc|sys)\//;

/** What the server says to the folders of a service. */
export function diskRules(value: unknown): [field: string, ok: boolean, code: string][] {
	if (value === undefined || value === null) return [];
	if (typeof value !== 'object' || Array.isArray(value))
		return [['config.disks', false, 'invalid_type']];
	const all = Object.entries(value).map(([name, folder]) => ({
		name,
		folder: typeof folder === 'string' ? folder.replace(/\/+$/, '') : null
	}));
	const free = (folder: string, name: string) =>
		folder.startsWith('/') &&
		!folder.split('/').includes('..') &&
		!TAKEN.test(folder) &&
		!CLOSED.test(folder) &&
		!all.some(
			(one) =>
				one.name !== name && (`${folder}/`.startsWith(`${one.folder}/`) || one.folder === folder)
		);
	return [
		['config.disks', all.length <= 8, 'too_long'],
		...all.map(({ name, folder }): [string, boolean, string] => {
			const field = `config.disks.${name}`;
			if (!NAME.test(name)) return [field, false, 'invalid_format'];
			if (folder === null) return [field, false, 'invalid_type'];
			return [field, free(folder, name), 'invalid_value'];
		})
	];
}

const of = (state: MockCompute, environmentId: string) =>
	(state.disks ?? []).filter((one) => one.environment_id === environmentId);

/** What a version of a service has of them once it is live, by the settings of now. */
export function mountDisks(
	state: MockCompute,
	environmentId: string,
	service: { name: string; config?: Record<string, unknown> }
): number {
	const folders = Object.entries((service.config?.disks ?? {}) as Record<string, string>);
	for (const one of of(state, environmentId))
		if (one.service_name === service.name) Object.assign(one, { path: null, in_use: false });
	for (const [key, path] of folders) {
		const name = `${service.name}/${key}`;
		const there = of(state, environmentId).find((one) => one.name === name);
		if (there) Object.assign(there, { path, in_use: true, lost_at: null });
		else
			(state.disks ??= []).push({
				id: uuid(),
				environment_id: environmentId,
				name,
				service_name: service.name,
				path,
				bytes_used: 1_310_720,
				in_use: true,
				lost_at: null,
				created_at: now()
			});
	}
	return folders.length;
}

/** Their server is gone, and what was on them. Its services stand still. */
export function loseDisks(state: MockCompute): void {
	for (const disk of state.disks ?? []) {
		disk.lost_at = now();
		const runtime = state.runtimes.find(
			(one) => one.environment_id === disk.environment_id && one.service_name === disk.service_name
		);
		if (runtime && disk.in_use)
			Object.assign(runtime, { status: 'stopped', status_message: 'disk_lost', instances: [] });
	}
}

/** Empty ones take their place. */
export function emptyDisks(state: MockCompute, environmentId: string): void {
	for (const disk of of(state, environmentId))
		if (disk.lost_at) Object.assign(disk, { bytes_used: 4096, lost_at: null, created_at: now() });
}

export const disksLostIn = (state: MockCompute, environmentId: string): boolean =>
	of(state, environmentId).some((one) => one.in_use && one.lost_at);

export const disksView = (state: MockCompute, environmentId: string, production: boolean): Disk[] =>
	of(state, environmentId)
		.map(({ environment_id: _, ...disk }) => ({
			...disk,
			backed_up: production && !state.saving?.saves?.off.includes(disk.id)
		}))
		.sort((a, b) => a.name.localeCompare(b.name));

/** The same as what an app has, for its backups (./app-backups). */
export function savingOf(state: MockCompute, environmentId: string): Saving {
	state.saving ??= { volumes: [], databases: [] };
	state.saving.volumes = of(state, environmentId).map((disk) => ({
		id: disk.id,
		name: disk.name,
		service_names: [disk.service_name],
		bytes_used: disk.bytes_used,
		in_use: disk.in_use
	}));
	return state.saving;
}
