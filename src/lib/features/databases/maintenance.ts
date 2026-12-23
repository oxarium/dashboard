import type { MaintenanceWindow, ScheduledMaintenance, Weekday } from '#lib/api/types.js';
import { tag } from '#lib/i18n/format.js';
import { m } from '#lib/paraglide/messages.js';

/** In the contract's order, Monday first. */
export const WEEKDAYS: readonly Weekday[] = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];

const DAY_INDEX: Record<Weekday, number> = {
	sun: 0,
	mon: 1,
	tue: 2,
	wed: 3,
	thu: 4,
	fri: 5,
	sat: 6
};

/** "Monday" / "Senin", from the browser, for a weekday of the contract. */
export function weekdayName(day: Weekday, locale = tag()): string {
	// 2024-01-07 was a Sunday: add the day's index.
	const date = new Date(Date.UTC(2024, 0, 7 + DAY_INDEX[day], 12));
	return new Intl.DateTimeFormat(locale, { weekday: 'long', timeZone: 'UTC' }).format(date);
}

/** Where to read the window from: the viewer's zone unless one is given; `now` picks the week. */
export type ZoneOptions = { locale?: string; timeZone?: string; now?: number };

const HOUR = 3600_000;

/** The next start of the window after `now`'s UTC midnight, as an instant. */
function nextStart(window: MaintenanceWindow, now: number): Date {
	const today = new Date(now);
	const start = new Date(
		Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate(), window.hour)
	);
	if (window.weekday) {
		const ahead = (DAY_INDEX[window.weekday] - start.getUTCDay() + 7) % 7;
		start.setUTCDate(start.getUTCDate() + ahead);
	}
	return start;
}

/** Days between an instant's UTC date and its date in `timeZone`: -1, 0 or 1. */
function dayShift(at: Date, timeZone: string | undefined): number {
	const parts = new Intl.DateTimeFormat('en-US', {
		timeZone,
		year: 'numeric',
		month: 'numeric',
		day: 'numeric'
	}).formatToParts(at);
	const part = (type: string) => Number(parts.find((p) => p.type === type)?.value);
	const local = Date.UTC(part('year'), part('month') - 1, part('day'));
	const utc = Date.UTC(at.getUTCFullYear(), at.getUTCMonth(), at.getUTCDate());
	return Math.round((local - utc) / (24 * HOUR));
}

const shifted = (day: Weekday, by: number): Weekday =>
	WEEKDAYS[(WEEKDAYS.indexOf(day) + by + 7) % 7];

/**
 * One UTC hour as the viewer reads it: "09.00–10.00" in Jakarta, "07.30–08.30" in Kolkata, the
 * minutes of its local start (to sort by), and how many days its local date is ahead of UTC.
 */
export function localHour(
	hour: number,
	{ locale = tag(), timeZone, now = Date.now() }: ZoneOptions = {}
): { label: string; minutes: number; shift: number } {
	const start = nextStart({ weekday: null, hour }, now);
	const time = new Intl.DateTimeFormat(locale, {
		hour: '2-digit',
		minute: '2-digit',
		hourCycle: 'h23',
		timeZone
	});
	const parts = new Intl.DateTimeFormat('en-US', {
		hour: 'numeric',
		minute: 'numeric',
		hourCycle: 'h23',
		timeZone
	}).formatToParts(start);
	const part = (type: string) => Number(parts.find((p) => p.type === type)?.value);
	return {
		label: `${time.format(start)}–${time.format(new Date(start.getTime() + HOUR))}`,
		minutes: part('hour') * 60 + part('minute'),
		shift: dayShift(start, timeZone)
	};
}

/** The 24 UTC hours a window can start at, in the order of the viewer's clock. */
export function localHours(options: ZoneOptions = {}): { hour: number; label: string }[] {
	return Array.from({ length: 24 }, (_, hour) => ({ hour, ...localHour(hour, options) }))
		.sort((a, b) => a.minutes - b.minutes)
		.map(({ hour, label }) => ({ hour, label }));
}

/** The viewer's day for a window kept in UTC: Sunday 23:00 UTC is Monday in Jakarta. */
export const localDay = (window: MaintenanceWindow, options: ZoneOptions = {}): Weekday | null =>
	window.weekday ? shifted(window.weekday, localHour(window.hour, options).shift) : null;

/** The UTC day to keep for a day the viewer chose at a UTC hour. */
export const utcDay = (day: Weekday, hour: number, options: ZoneOptions = {}): Weekday =>
	shifted(day, -localHour(hour, options).shift);

/** "Senin 02.00–03.00 WIB", "Setiap hari …" or "Tanpa jendela": in the viewer's zone, named. */
export function windowLabel(
	window: MaintenanceWindow | null | undefined,
	options: ZoneOptions = {}
): string {
	if (!window) return m.db_window_none();
	const { locale = tag(), timeZone, now = Date.now() } = options;
	const start = nextStart(window, now);
	const time = new Intl.DateTimeFormat(locale, {
		hour: '2-digit',
		minute: '2-digit',
		hourCycle: 'h23',
		timeZone
	});
	const zone =
		new Intl.DateTimeFormat(locale, { timeZoneName: 'short', timeZone })
			.formatToParts(start)
			.find((part) => part.type === 'timeZoneName')?.value ?? '';
	const range = {
		start: time.format(start),
		end: time.format(new Date(start.getTime() + HOUR)),
		zone
	};
	return window.weekday
		? m.db_window_label_day({
				day: new Intl.DateTimeFormat(locale, { weekday: 'long', timeZone }).format(start),
				...range
			})
		: m.db_window_label_daily(range);
}

/** "Planned restart", "Planned Postgres update", "Planned move". */
/** `hosted`: the reader does not run the servers, so none is named (all-cloud-plans.md). */
export function plannedTitle(work: ScheduledMaintenance, hosted = false): string {
	switch (work.kind) {
		case 'image_update':
			return m.db_planned_image_update();
		case 'move':
			return hosted ? m.db_planned_move_hosted() : m.db_planned_move();
		default:
			return m.db_planned_restart();
	}
}

/** What the database's users notice while it runs. */
export function plannedEffect(work: ScheduledMaintenance, hosted = false): string {
	if (work.kind !== 'move') return m.db_planned_restart_effect();
	return hosted ? m.db_planned_move_effect_hosted() : m.db_planned_move_effect();
}

/** The operator's reason; a drain is said in words. */
export function plannedReason(work: ScheduledMaintenance, hosted = false): string {
	if (work.reason !== 'drain') return work.reason;
	return hosted ? m.db_planned_reason_drain_hosted() : m.db_planned_reason_drain();
}
