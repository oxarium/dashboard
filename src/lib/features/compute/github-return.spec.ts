import { beforeEach, describe, expect, it, vi } from 'vitest';
import { REPOSITORY } from './deploys-api';
import { rememberGithubReturn, safeInstallUrl, takeGithubReturn } from './github-return';

const ORIGIN = 'https://dash.example.com';

describe('safeInstallUrl', () => {
	it('lets the person go to GitHub', () => {
		const url = 'https://github.com/apps/oxarium-acme/installations/new?state=abc';
		expect(safeInstallUrl(url, ORIGIN)).toBe(url);
	});
	it('lets the mock answer with this origin', () => {
		expect(safeInstallUrl(`${ORIGIN}/github/setup?state=x`, ORIGIN)).toBe(
			`${ORIGIN}/github/setup?state=x`
		);
	});
	it('refuses everything else', () => {
		for (const url of [
			'https://github.com.evil.example/apps/x',
			'https://evil.example/?next=https://github.com/',
			'http://github.com/apps/x',
			'javascript:alert(1)',
			'//github.com/apps/x',
			'/github/setup',
			''
		])
			expect(safeInstallUrl(url, ORIGIN)).toBeNull();
	});
});

describe('where to return after installing', () => {
	beforeEach(() => {
		const store = new Map<string, string>();
		vi.stubGlobal('sessionStorage', {
			getItem: (key: string) => store.get(key) ?? null,
			setItem: (key: string, value: string) => void store.set(key, value),
			removeItem: (key: string) => void store.delete(key)
		});
	});

	it('is read once', () => {
		rememberGithubReturn({ workspaceId: 'w1', path: '/w/acme/p/1/settings' });
		expect(takeGithubReturn()).toEqual({ workspaceId: 'w1', path: '/w/acme/p/1/settings' });
		expect(takeGithubReturn()).toBeNull();
	});
	it('never returns to another site', () => {
		for (const path of ['https://evil.example/', '//evil.example/x', '/\\evil.example', 'w/acme']) {
			sessionStorage.setItem('oxarium-github-return', JSON.stringify({ workspaceId: 'w1', path }));
			expect(takeGithubReturn()).toBeNull();
		}
	});
	it('ignores what it did not write', () => {
		sessionStorage.setItem('oxarium-github-return', 'not json');
		expect(takeGithubReturn()).toBeNull();
		sessionStorage.setItem('oxarium-github-return', JSON.stringify({ path: '/w/acme' }));
		expect(takeGithubReturn()).toBeNull();
	});
});

describe('repository names', () => {
	it('are owner/name', () => {
		expect(REPOSITORY.test('oxarium/template-next')).toBe(true);
		expect(REPOSITORY.test('acme-id/storefront.web_2')).toBe(true);
		for (const bad of ['storefront', 'a/b/c', 'acme id/x', 'https://github.com/a/b', '/x', 'a/'])
			expect(REPOSITORY.test(bad)).toBe(false);
	});
});
