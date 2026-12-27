import { describe, expect, it } from 'vitest';
import {
	definitionConfig,
	definitionFields,
	definitionValues,
	diskNames,
	validateDefinition,
	type DiskRow
} from './definition-form';
import type { ServiceDefinition } from './definitions-api';

const base = definitionValues();
const definition = (config: object, config_keys_from_file: string[] = []) =>
	({ config, config_keys_from_file }) as unknown as ServiceDefinition;

describe('definition form', () => {
	it('starts as a web service at the repository root with detection', () => {
		expect(base).toMatchObject({ kind: 'web', root: '.', builder: 'auto', port: '' });
	});

	it('reads an existing definition, with empty text for what is not set', () => {
		const definition = {
			name: 'report',
			kind: 'cron',
			root: 'jobs',
			config: { builder: 'node', start: 'node report.js', schedule: '0 18 * * *' }
		} as ServiceDefinition;
		expect(definitionValues(definition)).toMatchObject({
			name: 'report',
			kind: 'cron',
			root: 'jobs',
			builder: 'node',
			start: 'node report.js',
			build: '',
			schedule: '0 18 * * *'
		});
		const port = (config: object) =>
			definitionValues({ name: 'web', config } as ServiceDefinition).port;
		expect(port({ port: 3000 })).toBe('3000');
		// Nobody has set one: the image names it.
		expect(port({ port: null })).toBe('');
	});

	it('shows only the fields the kind and builder have', () => {
		expect(definitionFields({ kind: 'web', builder: 'dockerfile' })).toMatchObject({
			dockerfile: true,
			build: false,
			start: false,
			port: true,
			schedule: false
		});
		expect(definitionFields({ kind: 'worker', builder: 'node' })).toMatchObject({
			start: true,
			port: false
		});
		expect(definitionFields({ kind: 'cron', builder: 'static' })).toMatchObject({
			start: false,
			output: true,
			schedule: true
		});
	});

	it('checks the name only when creating, and the port and schedule where shown', () => {
		expect(validateDefinition({ ...base, name: '' }, true)).toEqual({ name: 'required' });
		expect(validateDefinition({ ...base, name: 'Web_1' }, true)).toEqual({ name: 'name_invalid' });
		expect(validateDefinition({ ...base, name: 'Web_1' }, false)).toEqual({});
		for (const port of ['0', '65536', '80a'])
			expect(validateDefinition({ ...base, name: 'web', port }, true)).toEqual({
				port: 'port_invalid'
			});
		expect(validateDefinition({ ...base, name: 'web', port: '80' }, true)).toEqual({});
		expect(validateDefinition({ ...base, name: 'web', port: ' ' }, true)).toEqual({});
		// A worker has no port: a stale value in the field is not checked.
		expect(validateDefinition({ ...base, name: 'jobs', kind: 'worker', port: '0' }, true)).toEqual(
			{}
		);
		expect(validateDefinition({ ...base, name: 'report', kind: 'cron' }, true)).toEqual({
			schedule: 'required'
		});
		expect(
			validateDefinition({ ...base, name: 'report', kind: 'cron', schedule: '0 18 * *' }, true)
		).toEqual({ schedule: 'schedule_invalid' });
	});

	it('sends cleared text as null and leaves out what the file sets', () => {
		const values = { ...base, builder: 'node' as const, build: ' npm run build ', port: '3000' };
		expect(definitionConfig(values)).toEqual({
			builder: 'node',
			build: 'npm run build',
			start: null,
			port: 3000
		});
		const file = definition({}, ['builder', 'start']);
		expect(definitionConfig({ ...values, port: '' }, file)).toEqual({
			build: 'npm run build',
			port: null
		});
	});
});

describe('the disks of a service', () => {
	const sent = (disks: DiskRow[], editing?: ServiceDefinition) =>
		definitionConfig({ ...base, disks }, editing).disks;

	it('calls a new one what its folder is called, and leaves the others their names', () => {
		const named = (...folders: string[]) =>
			diskNames(folders.map((folder) => ({ name: null, folder })));
		expect(named('/data')).toEqual(['data']);
		expect(named('/app/storage/Uploads 2026/')).toEqual(['uploads-2026']);
		expect(named('/var/lib/my_app.db')).toEqual(['my-app-db']);
		expect(named('/srv/a-very-long-folder-name-of-somebody')).toEqual(['a-very-long-folde']);
		expect(named('/42', '')).toEqual(['data', 'data-2']);
		expect(named('/a/files', '/b/files', '/c/files')).toEqual(['files', 'files-2', 'files-3']);
		expect(
			diskNames([
				{ name: null, folder: '/data' },
				{ name: 'data', folder: '/srv/old' }
			])
		).toEqual(['data-2', 'data']);
	});

	it('sends them where there are some, or were', () => {
		expect(definitionValues(definition({ disks: { data: '/data' } })).disks).toEqual([
			{ name: 'data', folder: '/data' }
		]);
		expect(sent([])).toBeUndefined();
		expect(sent([], definition({ disks: {} }))).toBeUndefined();
		expect(sent([{ name: null, folder: ' ' }])).toBeUndefined();
		expect(sent([{ name: null, folder: ' /data ' }])).toEqual({ data: '/data' });
		const has = definition({ disks: { data: '/data' } });
		expect(sent([{ name: 'data', folder: '/srv/data' }], has)).toEqual({ data: '/srv/data' });
		expect(sent([], has)).toEqual({});
		expect(sent([], definition({ disks: { data: '/data' } }, ['disks']))).toBeUndefined();
	});

	it('shows them for a static site only while it has some', () => {
		const shown = (disks: DiskRow[]) =>
			definitionFields({ kind: 'web', builder: 'static', disks }).disks;
		expect(shown([])).toBe(false);
		expect(shown([{ name: 'data', folder: '/data' }])).toBe(true);
		expect(definitionFields(base).disks).toBe(true);
	});
});
