import { describe, expect, it } from 'vitest';
import { dateTime, formatNumber, relativeTime, shortDate } from './format';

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
