import { describe, expect, it } from 'vitest';
import type { Analytics } from './api';
import { agesBehind } from './numbers';

const NOW = Date.parse('2026-12-14T12:00:00Z');
const ago = (hours: number) => new Date(NOW - hours * 3_600_000).toISOString();
const answer = (
	asOf: Analytics['numbers_as_of'] | undefined,
	totals: Partial<Analytics['totals']> = {},
	currency: string | null = 'IDR'
) =>
	({
		currency,
		numbers_as_of: asOf,
		totals: { new_users: 3, active_users: 9, revenue: 120_000, ...totals }
	}) as Analytics;

describe('the age of the user and revenue numbers', () => {
	it('says nothing while the hourly count keeps up', () => {
		expect(agesBehind(answer({ auth: ago(0.4), billing: ago(1.5) }), NOW)).toEqual([]);
	});

	it('names each count that is behind, with when it was counted', () => {
		expect(agesBehind(answer({ auth: ago(5), billing: ago(0.2) }), NOW)).toEqual([
			{ of: 'users', at: ago(5) }
		]);
		expect(agesBehind(answer({ auth: ago(30), billing: ago(49) }), NOW)).toEqual([
			{ of: 'users', at: ago(30) },
			{ of: 'revenue', at: ago(49) }
		]);
	});

	it('has no age for a number that is not shown, or was never counted', () => {
		const none = { new_users: null, active_users: null, revenue: null };
		expect(agesBehind(answer({ auth: ago(5), billing: ago(5) }, none), NOW)).toEqual([]);
		expect(agesBehind(answer({ auth: ago(5), billing: ago(5) }, {}, null), NOW)).toEqual([
			{ of: 'users', at: ago(5) }
		]);
		expect(agesBehind(answer({ auth: null, billing: null }), NOW)).toEqual([]);
	});

	it('reads the answer of a server from before the count', () => {
		expect(agesBehind(answer(undefined), NOW)).toEqual([]);
	});
});
