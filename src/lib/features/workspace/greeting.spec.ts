import { describe, expect, it } from 'vitest';
import { daypart, firstName } from './greeting';

describe('greeting', () => {
	it('names the part of the day as each language does', () => {
		expect([3, 4, 10, 11, 14, 15, 17, 18, 23].map((h) => daypart(h, 'id'))).toEqual([
			'night',
			'morning',
			'morning',
			'afternoon',
			'afternoon',
			'evening',
			'evening',
			'night',
			'night'
		]);
		expect([3, 4, 11, 12, 17, 18].map((h) => daypart(h, 'en'))).toEqual([
			'night',
			'morning',
			'morning',
			'afternoon',
			'afternoon',
			'night'
		]);
	});

	it('greets by the first name', () => {
		expect(firstName('Rani Wijaya')).toBe('Rani');
		expect(firstName('  Budi ')).toBe('Budi');
		expect(firstName('')).toBe('');
	});
});
