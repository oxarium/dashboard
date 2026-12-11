import { describe, expect, it } from 'vitest';
import { loginPathFor, safeNext } from './redirect';

describe('safeNext', () => {
	it.each([
		['/w/acme', '/w/acme'],
		['/w/acme/projects?create=1', '/w/acme/projects?create=1'],
		['/invite/abc123', '/invite/abc123'],
		['/account#sessions', '/account#sessions'],
		['/w/acme/../tokens', '/w/tokens']
	])('keeps same-origin path %s', (input, expected) => {
		expect(safeNext(input)).toBe(expected);
	});

	it.each([
		null,
		undefined,
		'',
		'https://evil.example',
		'http:/evil.example',
		'//evil.example',
		'///evil.example',
		'/\\evil.example',
		'\\\\evil.example',
		'/\t/evil.example',
		'/\n/evil.example',
		'javascript:alert(1)',
		'JAVASCRIPT:alert(1)',
		'data:text/html,hi',
		'%2F%2Fevil.example',
		'/..//evil.example',
		'/./..//evil.example',
		'w/acme',
		'/login',
		'/login?next=/x',
		'/setup',
		'/' + 'a'.repeat(3000)
	])('rejects %s', (input) => {
		expect(safeNext(input, '/fallback')).toBe('/fallback');
	});
});

describe('loginPathFor', () => {
	it('carries the current location', () => {
		expect(loginPathFor({ pathname: '/w/acme/tokens', search: '?x=1', hash: '' })).toBe(
			'/login?next=%2Fw%2Facme%2Ftokens%3Fx%3D1'
		);
	});
	it('drops the root and auth pages', () => {
		expect(loginPathFor({ pathname: '/', search: '', hash: '' })).toBe('/login');
		expect(loginPathFor({ pathname: '/login', search: '', hash: '' })).toBe('/login');
	});
});
