import { describe, expect, it } from 'vitest';
import {
	definitionConfig,
	definitionFields,
	definitionValues,
	validateDefinition
} from './definition-form';
import type { ServiceDefinition } from './definitions-api';

const base = definitionValues();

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
		expect(validateDefinition({ ...base, name: 'web', port: '80' }, true)).toEqual({
			port: 'port_invalid'
		});
		expect(validateDefinition({ ...base, name: 'web', port: ' ' }, true)).toEqual({});
		// A worker has no port: a stale value in the field is not checked.
		expect(validateDefinition({ ...base, name: 'jobs', kind: 'worker', port: '80' }, true)).toEqual(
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
		expect(definitionConfig({ ...values, port: '' }, ['builder', 'start'])).toEqual({
			build: 'npm run build',
			port: null
		});
	});
});
