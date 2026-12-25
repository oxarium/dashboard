import { afterEach, describe, expect, it, vi } from 'vitest';
import {
	change,
	compactMoney,
	compactNumber,
	dateTime,
	duration,
	formatNumber,
	inTimeZone,
	minorMoney,
	money,
	relativeTime,
	shortDate,
	sinceTime,
	weekday
} from './format';

const NOW = Date.parse('2026-12-11T10:00:00Z');
const ago = (seconds: number) => new Date(NOW - seconds * 1000).toISOString();

describe('relativeTime', () => {
	it('collapses recent times to now', () => {
		expect(relativeTime(ago(10), NOW, 'en-GB')).toBe('now');
		expect(relativeTime(ago(10), NOW, 'id-ID')).toBe('sekarang');
	});
	it('picks the largest fitting unit', () => {
		expect(relativeTime(ago(5 * 60), NOW, 'en-GB')).toBe('5 minutes ago');
		expect(relativeTime(ago(3 * 3600), NOW, 'id-ID')).toBe('3 jam yang lalu');
		expect(relativeTime(ago(24 * 3600), NOW, 'en-GB')).toBe('yesterday');
	});

	it('has a short form for a column of times', () => {
		expect(relativeTime(ago(52 * 60), NOW, 'en-GB', 'narrow')).toBe('52 min ago');
		expect(relativeTime(ago(3 * 3600), NOW, 'id-ID', 'narrow')).toBe('3 jam lalu');
		expect(relativeTime(ago(8 * 24 * 3600), NOW, 'en-GB', 'narrow')).toBe('1 wk ago');
		expect(relativeTime(ago(10), NOW, 'en-GB', 'narrow')).toBe('now');
	});
	it('spells days in Indonesian, so they never read as hours', () => {
		expect(relativeTime(ago(6 * 24 * 3600), NOW, 'id-ID', 'narrow')).toBe('6 hari lalu');
		expect(relativeTime(ago(2 * 3600), NOW, 'id-ID', 'narrow')).toBe('2 jam lalu');
		expect(
			relativeTime(new Date(NOW + 3 * 24 * 3600 * 1000).toISOString(), NOW, 'id-ID', 'narrow')
		).toBe('dalam 3 hari');
		expect(relativeTime(ago(6 * 24 * 3600), NOW, 'en-GB', 'narrow')).toBe('6 days ago');
	});
	it('handles the future', () => {
		expect(relativeTime(new Date(NOW + 7 * 24 * 3600 * 1000).toISOString(), NOW, 'en-GB')).toBe(
			'next week'
		);
	});
});

describe('formatNumber', () => {
	it('uses locale grouping', () => {
		expect(formatNumber(12345, 'id-ID')).toBe('12.345');
		expect(formatNumber(12345, 'en-GB')).toBe('12,345');
	});
});

describe('dateTime', () => {
	const iso = '2026-12-11T08:04:00Z';

	it.each(['id-ID', 'en-GB'])('formats date, time and zone in %s', (locale) => {
		const text = dateTime(iso, locale);
		expect(text).toContain('2026');
		expect(text).toMatch(/\d{2}[.:]\d{2}/);
	});

	it('formats a short date', () => {
		expect(shortDate(iso, 'en-GB')).toContain('2026');
	});
});

describe('money and change', () => {
	it('writes rupiah without cents', () => {
		expect(money(99000, 'IDR', 'id-ID').replace(/\s/g, ' ')).toBe('Rp 99.000');
		expect(compactMoney(7_540_000, 'IDR', 'id-ID').replace(/\s/g, ' ')).toBe('Rp 7,5 jt');
	});
	it('reads a platform amount in the minor units of its currency', () => {
		const plain = (text: string) => text.replace(/\s/g, ' ');
		expect(plain(minorMoney(60_000, 'IDR', 'id-ID'))).toBe('Rp 60.000');
		// Cents show only when there are some.
		expect(minorMoney(2_000, 'USD', 'en-GB')).toBe('$20');
		expect(minorMoney(2_037, 'USD', 'en-GB')).toBe('$20.37');
		expect(plain(minorMoney(2_037, 'USD', 'id-ID'))).toBe('$20,37');
	});
	it('signs a change against the earlier period', () => {
		expect(change(120, 100, 'en-GB')).toBe('+20%');
		expect(change(80, 100, 'en-GB')).toBe('-20%');
		expect(change(100, 100, 'en-GB')).toBe('0%');
	});
	it('has no percentage when there is nothing to compare with', () => {
		expect(change(50, 0, 'en-GB')).toBeNull();
		expect(change(Number.NaN, 10, 'en-GB')).toBeNull();
	});
	it('writes durations in minutes and seconds', () => {
		expect(duration(83_000)).toBe('1m 23s');
		expect(duration(9_400)).toBe('9s');
		expect(duration(-5)).toBe('0s');
	});
	it('abbreviates large counts', () => {
		expect(compactNumber(3_340, 'en-US')).toBe('3.3K');
		expect(compactNumber(12_400, 'id-ID').replace(/\s/g, ' ')).toBe('12,4 rb');
	});
});

describe('inTimeZone', () => {
	it('labels a day by its own midnight, not the browser zone', () => {
		// 00:00 in Jakarta is 17:00 UTC the day before.
		const day = inTimeZone({ day: 'numeric', month: 'short' }, 'Asia/Jakarta', 'en-GB');
		expect(day('2026-12-12T17:00:00Z')).toBe('13 Dec');
		expect(
			inTimeZone({ day: 'numeric', month: 'short' }, 'UTC', 'en-GB')('2026-12-12T17:00:00Z')
		).toBe('12 Dec');
	});
	it('falls back to the browser zone for a zone it does not know', () => {
		expect(() =>
			inTimeZone({ day: 'numeric' }, 'Mars/Olympus', 'en-GB')('2026-12-12T17:00:00Z')
		).not.toThrow();
	});
});

describe('weekday', () => {
	it("speaks the page's language, not the browser's", () => {
		expect(weekday('2026-12-10T12:00:00Z', 'id-ID')).toBe('Kam');
		expect(weekday('2026-12-10T12:00:00Z', 'en-GB')).toBe('Thu');
	});
});

describe('sinceTime', () => {
	afterEach(() => vi.useRealTimers());
	it('names the day only when it was another one', () => {
		vi.useFakeTimers({ now: new Date(2026, 11, 25, 14, 30) });
		const at = (day: number, hour: number) => new Date(2026, 11, day, hour, 2).toISOString();
		expect(sinceTime(at(25, 14), 'en-GB')).toBe('14:02');
		expect(sinceTime(at(25, 0), 'id-ID')).toBe('00.02');
		expect(sinceTime(at(24, 23), 'en-GB')).toBe('24 Dec, 23:02');
	});
});
