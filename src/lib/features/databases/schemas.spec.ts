import { describe, expect, it } from 'vitest';
import { ownFirst } from './schemas';

describe('ownFirst', () => {
	it('lists what people own before what the platform keeps', () => {
		const named = (name: string, locked = false) => ({ name, locked });
		const server = [
			named('_platform', true),
			named('auth', true),
			named('blog'),
			named('public'),
			named('shop')
		];
		expect(ownFirst(server).map((schema) => schema.name)).toEqual([
			'public',
			'blog',
			'shop',
			'_platform',
			'auth'
		]);
		// The server's own order is left as it came.
		expect(server.map((schema) => schema.name).indexOf('_platform')).toBe(0);
	});
});
