import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
	checkRestoreTime,
	inputBounds,
	knownBackupSize,
	parseLocalInput,
	toLocalInput,
	utcOffset,
	windowPosition
} from './restore';

// People pick times in their own zone; pin one with an offset so mistakes show.
const previousTz = process.env.TZ;
beforeAll(() => {
	process.env.TZ = 'Asia/Jakarta';
});
afterAll(() => {
	process.env.TZ = previousTz;
});

const window = { earliest: '2026-12-04T03:00:00.250Z', latest: '2026-12-11T02:59:59.750Z' };

describe('parseLocalInput', () => {
	it('reads datetime-local values in the local zone', () => {
		expect(parseLocalInput('2026-12-10T10:30')?.toISOString()).toBe('2026-12-10T03:30:00.000Z');
		expect(parseLocalInput('2026-12-10T10:30:15')?.toISOString()).toBe('2026-12-10T03:30:15.000Z');
	});

	it('rejects malformed and rolled-over dates', () => {
		expect(parseLocalInput('')).toBeNull();
		expect(parseLocalInput('2026-12-10 10:30')).toBeNull();
		expect(parseLocalInput('2026-02-31T10:00')).toBeNull();
		expect(parseLocalInput('2026-12-10T25:00')).toBeNull();
	});

	it('round-trips with toLocalInput', () => {
		const date = new Date('2026-12-10T03:30:15Z');
		expect(toLocalInput(date)).toBe('2026-12-10T10:30:15');
		expect(parseLocalInput(toLocalInput(date))?.getTime()).toBe(date.getTime());
	});
});

describe('checkRestoreTime', () => {
	it('accepts a time inside the window and returns UTC', () => {
		expect(checkRestoreTime('2026-12-10T10:30', window)).toEqual({
			ok: true,
			iso: '2026-12-10T03:30:00.000Z'
		});
	});

	it('says what is wrong', () => {
		expect(checkRestoreTime('  ', window)).toEqual({ ok: false, error: 'required' });
		expect(checkRestoreTime('yesterday', window)).toEqual({ ok: false, error: 'invalid' });
		expect(checkRestoreTime('2026-12-04T09:59', window)).toEqual({
			ok: false,
			error: 'before_window'
		});
		expect(checkRestoreTime('2026-12-11T10:00', window)).toEqual({
			ok: false,
			error: 'after_window'
		});
		expect(checkRestoreTime('2026-12-10T10:30', { earliest: null, latest: null })).toEqual({
			ok: false,
			error: 'no_window'
		});
	});

	it('is exact at the edges (milliseconds count)', () => {
		// 10:00:00 local = 03:00:00.000Z, before the window's 03:00:00.250Z.
		expect(checkRestoreTime('2026-12-04T10:00:00', window)).toMatchObject({ ok: false });
		expect(checkRestoreTime('2026-12-04T10:00:01', window)).toMatchObject({ ok: true });
		expect(checkRestoreTime('2026-12-11T09:59:59', window)).toMatchObject({ ok: true });
	});
});

describe('inputBounds', () => {
	it('rounds inwards to whole seconds, in local time', () => {
		expect(inputBounds(window)).toEqual({ min: '2026-12-04T10:00:01', max: '2026-12-11T09:59:59' });
		const bounds = inputBounds(window)!;
		expect(checkRestoreTime(bounds.min, window).ok).toBe(true);
		expect(checkRestoreTime(bounds.max, window).ok).toBe(true);
	});

	it('is empty without a window', () => {
		expect(inputBounds({ earliest: null, latest: '2026-12-11T00:00:00Z' })).toBeNull();
		expect(
			inputBounds({ earliest: '2026-12-11T00:00:00.900Z', latest: '2026-12-11T00:00:00.950Z' })
		).toBeNull();
	});
});

describe('labels and timeline', () => {
	it('names the offset', () => {
		expect(utcOffset(new Date('2026-12-11T00:00:00Z'))).toBe('UTC+07:00');
	});

	it('places instants on the window, clamped', () => {
		const span = { earliest: '2026-12-01T00:00:00Z', latest: '2026-12-11T00:00:00Z' };
		expect(windowPosition('2026-12-06T00:00:00Z', span)).toBe(50);
		expect(windowPosition('2026-11-01T00:00:00Z', span)).toBe(0);
		expect(windowPosition('2027-01-01T00:00:00Z', span)).toBe(100);
		expect(windowPosition('2026-12-06T00:00:00Z', { earliest: null, latest: null })).toBe(0);
	});
});

describe('knownBackupSize', () => {
	it('shows the size only once it has been counted', () => {
		expect(knownBackupSize(null)).toBeNull();
		expect(knownBackupSize(undefined)).toBeNull();
		// Right after the first backup the daily count has not run yet.
		expect(knownBackupSize(0)).toBeNull();
		expect(knownBackupSize(48_000_000)).toBe(48_000_000);
	});
});
