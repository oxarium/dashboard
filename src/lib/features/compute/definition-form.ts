import {
	SERVICE_NAME,
	type DefinitionKind,
	type ServiceBuilder,
	type ServiceConfigInput,
	type ServiceDefinition
} from './definitions-api';

/** What the form holds: text as typed. Empty text means "let detection decide". */
export type DefinitionValues = {
	name: string;
	kind: DefinitionKind;
	root: string;
	builder: ServiceBuilder;
	dockerfile: string;
	build: string;
	start: string;
	output: string;
	port: string;
	schedule: string;
	disks: DiskRow[];
};

/** A disk as the form holds it. What is on it is found by its name, so one that is there keeps that. */
export type DiskRow = { name: string | null; folder: string };

export type DefinitionError = 'required' | 'name_invalid' | 'port_invalid' | 'schedule_invalid';

export function definitionValues(definition?: ServiceDefinition): DefinitionValues {
	const config: ServiceConfigInput = definition?.config ?? {};
	return {
		name: definition?.name ?? '',
		kind: definition?.kind ?? 'web',
		root: definition?.root ?? '.',
		builder: config.builder ?? 'auto',
		dockerfile: config.dockerfile ?? '',
		build: config.build ?? '',
		start: config.start ?? '',
		output: config.output ?? '',
		// Nobody has set one: it is the port that the image names.
		port: config.port ? String(config.port) : '',
		schedule: config.schedule ?? '',
		disks: Object.entries(config.disks ?? {}).map(([name, folder]) => ({ name, folder }))
	};
}

/** Which optional fields a kind and builder have at all. */
export function definitionFields(
	values: Pick<DefinitionValues, 'kind' | 'builder'> & Partial<Pick<DefinitionValues, 'disks'>>
) {
	return {
		dockerfile: values.builder === 'dockerfile',
		// A Dockerfile says how to build and start; a static site has nothing to start.
		build: values.builder !== 'dockerfile',
		start: values.builder !== 'dockerfile' && values.builder !== 'static',
		output: values.builder === 'static' || values.builder === 'vite',
		port: values.kind === 'web' || values.kind === 'api',
		schedule: values.kind === 'cron',
		// A static site runs no code that writes: one that still has a disk has to lose it.
		disks: values.builder !== 'static' || Boolean(values.disks?.length)
	};
}

/** The most that a service has (contract compute.md, "Disks"). */
export const MOST_DISKS = 8;

/** What a new disk is called: as its folder is, /app/uploads → uploads. */
export function nameOfDisk(folder: string, taken: readonly string[]): string {
	const last = folder.split('/').filter(Boolean).at(-1) ?? '';
	const name =
		last
			.toLowerCase()
			.replace(/[^a-z0-9]+/g, '-')
			.replace(/^[^a-z]+/, '')
			.slice(0, 17)
			.replace(/-+$/, '') || 'data';
	for (let i = 1; ; i += 1) {
		const free = i === 1 ? name : `${name}-${i}`;
		if (!taken.includes(free)) return free;
	}
}

/** The names of all of them, in the order of the rows. */
export function diskNames(rows: readonly DiskRow[]): string[] {
	const taken = rows.flatMap(({ name }) => (name ? [name] : []));
	return rows.map(({ name, folder }) => {
		if (name) return name;
		const free = nameOfDisk(folder, taken);
		taken.push(free);
		return free;
	});
}

export function validateDefinition(
	values: DefinitionValues,
	creating: boolean
): Partial<Record<keyof DefinitionValues, DefinitionError>> {
	const errors: Partial<Record<keyof DefinitionValues, DefinitionError>> = {};
	const shown = definitionFields(values);
	if (creating) {
		if (!values.name) errors.name = 'required';
		else if (!SERVICE_NAME.test(values.name)) errors.name = 'name_invalid';
	}
	if (shown.port && values.port.trim()) {
		const port = Number(values.port);
		if (!/^\d{4,5}$/.test(values.port.trim()) || port < 1024 || port > 65535)
			errors.port = 'port_invalid';
	}
	if (shown.schedule) {
		if (!values.schedule.trim()) errors.schedule = 'required';
		else if (values.schedule.trim().split(/\s+/).length !== 5) errors.schedule = 'schedule_invalid';
	}
	return errors;
}

/**
 * The config to send. Keys the repository's file sets are left out (the API refuses them), and
 * so are fields the kind or builder does not have. Cleared text is sent as null.
 */
export function definitionConfig(
	values: DefinitionValues,
	editing?: Pick<ServiceDefinition, 'config' | 'config_keys_from_file'>
): ServiceConfigInput {
	const shown = definitionFields(values);
	const text = (value: string) => value.trim() || null;
	const config: ServiceConfigInput = { builder: values.builder };
	if (shown.dockerfile) config.dockerfile = text(values.dockerfile);
	if (shown.build) config.build = text(values.build);
	if (shown.start) config.start = text(values.start);
	if (shown.output) config.output = text(values.output);
	if (shown.port) config.port = values.port.trim() ? Number(values.port) : null;
	if (shown.schedule) config.schedule = text(values.schedule);
	// An older server does not know disks: they are sent where there are some, or were.
	const names = diskNames(values.disks);
	const disks: Record<string, string> = {};
	for (const [i, { folder }] of values.disks.entries()) {
		const name = names[i];
		if (name && folder.trim()) disks[name] = folder.trim();
	}
	if ([disks, editing?.config.disks ?? {}].some((one) => Object.keys(one).length > 0))
		config.disks = disks;
	for (const key of editing?.config_keys_from_file ?? [])
		delete config[key as keyof ServiceConfigInput];
	return config;
}
