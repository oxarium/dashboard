import type { Environment } from '#lib/api/types.js';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { currentEnvironment, environmentPath, rememberEnvironment } from './current-env.svelte';

const env = (name: string, kind: Environment['kind'] = 'preview'): Environment => ({
	id: `id-${name}`,
	project_id: 'p1',
	name,
	kind,
	variables_count: 0,
	created_at: '2026-12-01T00:00:00Z'
});
const ENVIRONMENTS = [env('production', 'production'), env('preview'), env('feat-x')];

/** The tests run without a browser: a Map stands in for localStorage. */
function stubStorage(): void {
	const store = new Map<string, string>();
	vi.stubGlobal('localStorage', {
		getItem: (key: string) => store.get(key) ?? null,
		setItem: (key: string, value: string) => void store.set(key, value),
		clear: () => store.clear()
	});
}

describe('currentEnvironment', () => {
	beforeEach(stubStorage);

	it('follows the URL when it names an environment', () => {
		expect(currentEnvironment('p1', ENVIRONMENTS, 'preview')?.name).toBe('preview');
	});
	it('falls back to production when nothing was used before', () => {
		expect(currentEnvironment('p1', ENVIRONMENTS, undefined)?.name).toBe('production');
	});
	it('remembers the last environment per project', () => {
		rememberEnvironment('p1', 'feat-x');
		expect(currentEnvironment('p1', ENVIRONMENTS, undefined)?.name).toBe('feat-x');
		expect(currentEnvironment('p2', ENVIRONMENTS, undefined)?.name).toBe('production');
	});
	it('ignores a remembered environment that no longer exists', () => {
		rememberEnvironment('p1', 'deleted-branch');
		expect(currentEnvironment('p1', ENVIRONMENTS, undefined)?.name).toBe('production');
	});
	it('has no environment outside a project', () => {
		expect(currentEnvironment(undefined, [], undefined)).toBeUndefined();
	});
});

describe('environmentPath', () => {
	it('keeps the page when switching environments', () => {
		expect(
			environmentPath('/w/acme/p/1/env/production/database/tables', 'production', 'preview')
		).toBe('/w/acme/p/1/env/preview/database/tables');
	});
	it('only replaces the environment segment', () => {
		expect(environmentPath('/w/acme/p/1/env/env/variables', 'env', 'preview')).toBe(
			'/w/acme/p/1/env/preview/variables'
		);
	});
	it('returns null on pages that do not belong to an environment', () => {
		expect(environmentPath('/w/acme/p/1/settings', 'production', 'preview')).toBeNull();
	});
});
