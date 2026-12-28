import { describe, expect, it } from 'vitest';
import type { Deployment } from './api';
import { Choice, likely, type FoundApp } from './choice.svelte';

const app = (name: string): FoundApp => ({
	name,
	kind: 'web',
	root: `apps/${name}`,
	framework: 'Next.js',
	build: null
});
const failed = (id: string, ...names: string[]) =>
	({ id, choice: { service_name: 'web', apps: names.map(app) } }) as Deployment;

describe('several apps in one repository', () => {
	it('begin with the one that most people mean', () => {
		const first = (...names: string[]) => likely(names.map(app));
		expect(first('api', 'docs', 'web')).toBe('web');
		expect(first('admin', 'app', 'www')).toBe('app');
		expect(first('docs', 'shop')).toBe('shop');
		expect(first('docs')).toBe('docs');
		expect(first()).toBeUndefined();
	});

	it('are picked in the order in which they are shown', () => {
		const choice = new Choice(() => failed('one', 'api', 'docs', 'web'));
		expect(choice.picked).toEqual(['web']);
		choice.pick('api', true);
		expect(choice.picked).toEqual(['api', 'web']);
		choice.pick('web', false);
		choice.pick('api', false);
		expect(choice.picked).toEqual([]);
	});

	it('are asked for anew by the next deployment', () => {
		let current: Deployment | undefined = failed('one', 'docs', 'web');
		const choice = new Choice(() => current);
		choice.pick('docs', true);
		current = failed('two', 'shop', 'docs');
		expect(choice.picked).toEqual(['shop']);
		current = undefined;
		expect([choice.open, choice.picked]).toEqual([false, []]);
	});
});

describe('a compose file beside them', () => {
	const compose = { file: 'docker-compose.yml', services: [] };
	const found = (...names: string[]) =>
		({
			id: 'one',
			choice: { service_name: 'web', apps: names.map(app), compose }
		}) as unknown as Deployment;

	it('runs whole unless somebody wants only some of the apps', () => {
		const choice = new Choice(() => found('vote', 'worker'));
		expect([choice.whole, choice.made]).toEqual([true, true]);
		expect(choice.file).toEqual({ deployment: 'one', path: 'docker-compose.yml' });
		choice.whole = false;
		expect(choice.file).toBeNull();
		expect(choice.picked).toEqual(['vote']);
		choice.pick('vote', false);
		expect(choice.made).toBe(false);
		choice.whole = true;
		expect([choice.made, choice.picked]).toEqual([true, []]);
	});

	it('is all there is to choose in a repository without a known app', () => {
		const choice = new Choice(() => found());
		choice.whole = false;
		expect([choice.open, choice.whole]).toEqual([true, true]);
	});

	it('is asked about again when a deployment of it lacks an answer', () => {
		const one = {
			id: 'two',
			status_message: 'config_invalid',
			source: { type: 'git', compose_file: 'compose.yml' }
		} as unknown as Deployment;
		const choice = new Choice(() => one);
		expect(choice.open).toBe(false);
		expect(choice.file).toEqual({ deployment: 'two', path: 'compose.yml' });
		const other = { ...one, status_message: 'build_failed' } as Deployment;
		expect(new Choice(() => other).file).toBeNull();
	});
});
