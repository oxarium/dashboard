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
