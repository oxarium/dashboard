import { describe, expect, it } from 'vitest';
import { labelIndexes, niceScale } from './scale';

describe('niceScale', () => {
	it('ends on a round number at or above the highest value', () => {
		expect(niceScale(875_000)).toEqual({
			max: 1_000_000,
			ticks: [0, 250_000, 500_000, 750_000, 1_000_000]
		});
		expect(niceScale(200_000).max).toBe(200_000);
		expect(niceScale(37).ticks).toEqual([0, 10, 20, 30, 40]);
	});
	it('starts at zero and never has more than a handful of ticks', () => {
		for (const highest of [1, 3, 7, 19, 64, 101, 999, 12_345, 8_330_000]) {
			const { max, ticks } = niceScale(highest);
			expect(ticks[0]).toBe(0);
			expect(max).toBeGreaterThanOrEqual(highest);
			expect(ticks.length).toBeGreaterThanOrEqual(2);
			expect(ticks.length).toBeLessThanOrEqual(6);
		}
	});
	it('puts bytes on binary steps', () => {
		const MIB = 1024 ** 2;
		expect(niceScale(1024 * MIB, { binary: true }).ticks).toEqual(
			[0, 256, 512, 768, 1024].map((v) => v * MIB)
		);
		expect(niceScale(10 * 1024 * MIB, { binary: true }).ticks).toEqual(
			[0, 4, 8, 12].map((v) => v * 1024 * MIB)
		);
		expect(niceScale(900, { binary: true }).ticks).toEqual([0, 256, 512, 768, 1024]);
	});
	it('keeps counts whole', () => {
		expect(niceScale(3, { integer: true }).ticks).toEqual([0, 1, 2, 3]);
		expect(niceScale(1, { integer: true }).ticks).toEqual([0, 1]);
	});
	it('has no binary noise in fractional ticks', () => {
		expect(niceScale(0.9).ticks).toEqual([0, 0.25, 0.5, 0.75, 1]);
	});
	it('still draws an axis when there is nothing to plot', () => {
		expect(niceScale(0)).toEqual({ max: 1, ticks: [0, 1] });
		expect(niceScale(Number.NaN)).toEqual({ max: 1, ticks: [0, 1] });
	});
});

describe('labelIndexes', () => {
	it('labels the newest point and steps back evenly', () => {
		expect(labelIndexes(30, 4)).toEqual([9, 19, 29]);
		expect(labelIndexes(30, 1)).toEqual([0, 29]);
		expect(labelIndexes(8, 6.5)).toEqual([1, 3, 5, 7]);
		expect(labelIndexes(24, 7)).toEqual([3, 7, 11, 15, 19, 23]);
	});
	it('labels every point when there is room', () => {
		expect(labelIndexes(3, 10)).toEqual([0, 1, 2]);
	});
	it('handles one point and none', () => {
		expect(labelIndexes(1, 5)).toEqual([0]);
		expect(labelIndexes(0, 5)).toEqual([]);
	});
});
