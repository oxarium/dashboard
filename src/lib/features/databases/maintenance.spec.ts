import { describe, expect, it } from 'vitest';
import { localWindow, weekdayName, windowLabel } from './maintenance';

describe('maintenance window text', () => {
	it('names weekdays from the browser, Monday to Sunday', () => {
		expect(weekdayName('mon', 'en-GB')).toBe('Monday');
		expect(weekdayName('sun', 'en-GB')).toBe('Sunday');
		expect(weekdayName('sun', 'id-ID')).toBe('Minggu');
	});

	it('says the window in UTC, wrapping at midnight', () => {
		expect(windowLabel({ weekday: 'sun', hour: 2 }, 'en-GB')).toContain('Sunday, 02:00–03:00 UTC');
		expect(windowLabel({ weekday: null, hour: 23 })).toContain('23:00–00:00 UTC');
	});

	it('adds the viewer’s local time, with the day it falls on', () => {
		// Wednesday 2026-12-16: the next Sunday 23:00 UTC is Monday 06:00 in Jakarta.
		const now = Date.UTC(2026, 11, 16, 12);
		const options = { locale: 'en-GB', timeZone: 'Asia/Jakarta', now };
		expect(localWindow({ weekday: 'sun', hour: 23 }, options)).toBe('Monday 06:00–07:00');
		expect(localWindow({ weekday: null, hour: 2 }, options)).toBe('09:00–10:00');
		expect(
			localWindow({ weekday: 'sun', hour: 2 }, { ...options, timeZone: 'UTC' })
		).toBeUndefined();
	});
});
