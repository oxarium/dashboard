import { describe, expect, it } from 'vitest';
import { localDay, localHours, utcDay, weekdayName, windowLabel } from './maintenance';

// Wednesday 2026-12-16, noon UTC.
const now = Date.UTC(2026, 11, 16, 12);
const jakarta = { locale: 'en-GB', timeZone: 'Asia/Jakarta', now };

describe('maintenance window text', () => {
	it('names weekdays from the browser, Monday to Sunday', () => {
		expect(weekdayName('mon', 'en-GB')).toBe('Monday');
		expect(weekdayName('sun', 'en-GB')).toBe('Sunday');
		expect(weekdayName('sun', 'id-ID')).toBe('Minggu');
	});

	it("says the window in the viewer's zone, with the zone's name", () => {
		expect(
			windowLabel({ weekday: 'sun', hour: 2 }, { locale: 'en-GB', timeZone: 'UTC', now })
		).toBe('Sunday 02:00–03:00 UTC');
		// Sunday 23:00 UTC is Monday morning in Jakarta.
		expect(windowLabel({ weekday: 'sun', hour: 23 }, jakarta)).toBe('Monday 06:00–07:00 GMT+7');
		expect(windowLabel({ weekday: 'sun', hour: 19 }, { ...jakarta, locale: 'id-ID' })).toBe(
			'Senin 02.00–03.00 WIB'
		);
		expect(windowLabel({ weekday: null, hour: 23 }, { ...jakarta, timeZone: 'UTC' })).toContain(
			'23:00–00:00 UTC'
		);
	});
});

describe('maintenance window choice', () => {
	it("offers the 24 UTC hours in the order of the viewer's clock", () => {
		const hours = localHours(jakarta);
		expect(hours).toHaveLength(24);
		expect(hours[0]).toEqual({ hour: 17, label: '00:00–01:00' });
		// A zone with half hours starts its windows at :30.
		expect(localHours({ ...jakarta, timeZone: 'Asia/Kolkata' })[0]).toEqual({
			hour: 19,
			label: '00:30–01:30'
		});
	});

	it('moves the day with the zone, both ways', () => {
		expect(localDay({ weekday: 'sun', hour: 23 }, jakarta)).toBe('mon');
		expect(localDay({ weekday: 'sun', hour: 2 }, jakarta)).toBe('sun');
		expect(localDay({ weekday: null, hour: 23 }, jakarta)).toBeNull();
		expect(utcDay('mon', 23, jakarta)).toBe('sun');
		expect(utcDay('mon', 2, jakarta)).toBe('mon');
		// West of UTC the local day is the day before.
		expect(
			localDay({ weekday: 'mon', hour: 2 }, { ...jakarta, timeZone: 'America/New_York' })
		).toBe('sun');
		expect(utcDay('sun', 2, { ...jakarta, timeZone: 'America/New_York' })).toBe('mon');
	});
});
