import { describe, expect, it } from 'vitest';
import { registryHost, REPOSITORY } from './deploys-api';
import { safeInstallUrl } from './install-url';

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

describe('repository names', () => {
	it('are owner/name', () => {
		expect(REPOSITORY.test('oxarium/template-next')).toBe(true);
		expect(REPOSITORY.test('acme-id/storefront.web_2')).toBe(true);
		for (const bad of ['storefront', 'a/b/c', 'acme id/x', 'https://github.com/a/b', '/x', 'a/'])
			expect(REPOSITORY.test(bad)).toBe(false);
	});
});

describe('registryHost', () => {
	it('keeps the host of what people paste', () => {
		expect(registryHost('ghcr.io')).toBe('ghcr.io');
		expect(registryHost(' https://GHCR.io/acme/web:1.2 ')).toBe('ghcr.io');
		expect(registryHost('registry.example.com:5000/acme/web')).toBe('registry.example.com:5000');
		expect(registryHost('localhost:5000')).toBe('localhost:5000');
	});
	it('refuses what is not a host', () => {
		for (const bad of [
			'',
			'acme/web',
			'ghcr',
			'ghcr.io:0',
			'ghcr.io:70000',
			'user@ghcr.io',
			'a b.io'
		])
			expect(registryHost(bad)).toBeUndefined();
	});
});
