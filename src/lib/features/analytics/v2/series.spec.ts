import { describe, expect, it } from 'vitest';
import { bucketCount, bucketOf, bucketsUntil, dense } from './series';

const NOW = Date.parse('2026-12-16T02:30:00Z'); // 09:30 in Jakarta (UTC+7)

describe('analytics series', () => {
	it('names buckets in the project time zone, as the API does', () => {
		expect(bucketOf(NOW, 'day', 'Asia/Jakarta')).toBe('2026-12-16T00:00:00');
		expect(bucketOf(NOW, 'hour', 'Asia/Jakarta')).toBe('2026-12-16T09:00:00');
		expect(bucketOf(NOW, 'minute', 'UTC')).toBe('2026-12-16T02:30:00');
		expect(bucketOf(NOW, 'month', 'Asia/Jakarta')).toBe('2026-12-01T00:00:00');
		// 02:30 UTC is still the 15th in New York.
		expect(bucketOf(NOW, 'day', 'America/New_York')).toBe('2026-12-15T00:00:00');
	});

	it('lists every bucket of a range, ending with the current one', () => {
		const days = bucketsUntil(NOW, bucketCount('7d', 'day'), 'day', 'Asia/Jakarta');
		expect(days).toHaveLength(7);
		expect(days[0]).toBe('2026-12-10T00:00:00');
		expect(days.at(-1)).toBe('2026-12-16T00:00:00');
		expect(bucketsUntil(NOW, bucketCount('24h', 'hour'), 'hour', 'Asia/Jakarta')).toHaveLength(24);
		const months = bucketsUntil(NOW, bucketCount('12mo', 'month'), 'month', 'Asia/Jakarta');
		expect(months[0]).toBe('2026-01-01T00:00:00');
		expect(months.at(-1)).toBe('2026-12-01T00:00:00');
	});

	it('adds the missing buckets and keeps the answered ones in order', () => {
		const keys = bucketsUntil(NOW, 3, 'day', 'Asia/Jakarta');
		const rows = dense([{ bucket: '2026-12-16T00:00:00', visitors: 40 }], keys, (bucket) => ({
			bucket,
			visitors: 0
		}));
		expect(rows).toEqual([
			{ bucket: '2026-12-14T00:00:00', visitors: 0 },
			{ bucket: '2026-12-15T00:00:00', visitors: 0 },
			{ bucket: '2026-12-16T00:00:00', visitors: 40 }
		]);
	});
});
