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

/** "02:00", the start of an hour in UTC. */
export const utcHour = (hour: number): string => `${String(hour).padStart(2, '0')}:00`;

/** "Sunday, 02:00–03:00 UTC", "Every day, …" or "No window". */
export function windowLabel(window: MaintenanceWindow | null | undefined, locale = tag()): string {
	if (!window) return m.db_window_none();
	const start = utcHour(window.hour);
	const end = utcHour((window.hour + 1) % 24);
	return window.weekday
		? m.db_window_label_day({ day: weekdayName(window.weekday, locale), start, end })
		: m.db_window_label_daily({ start, end });
}

/**
 * The window in the viewer's time zone, e.g. "Monday 09:00–10:00" for Sunday 02:00 UTC seen from
 * Jakarta; undefined when the viewer is on UTC (nothing to add). `now` picks the week, so the
 * day is right across a daylight-saving change.
 */
export function localWindow(
	window: MaintenanceWindow,
	{
		locale = tag(),
		timeZone,
		now = Date.now()
	}: { locale?: string; timeZone?: string; now?: number } = {}
): string | undefined {
	const today = new Date(now);
	const start = new Date(
		Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate(), window.hour)
	);
	if (window.weekday) {
		const ahead = (DAY_INDEX[window.weekday] - start.getUTCDay() + 7) % 7;
		start.setUTCDate(start.getUTCDate() + ahead);
	}
	const end = new Date(start.getTime() + 3600_000);
	const time = new Intl.DateTimeFormat(locale, {
		hour: '2-digit',
		minute: '2-digit',
		hourCycle: 'h23',
		timeZone
	});
	const dayAndTime: Intl.DateTimeFormatOptions = {
		weekday: 'long',
		hour: '2-digit',
		minute: '2-digit',
		hourCycle: 'h23'
	};
	const utc = new Intl.DateTimeFormat(locale, { ...dayAndTime, timeZone: 'UTC' });
	const local = new Intl.DateTimeFormat(locale, { ...dayAndTime, timeZone });
	// The same hour and day as in UTC: nothing to add.
	if (local.format(start) === utc.format(start)) return undefined;
	const range = `${time.format(start)}–${time.format(end)}`;
	if (!window.weekday) return range;
	const day = new Intl.DateTimeFormat(locale, { weekday: 'long', timeZone }).format(start);
	return `${day} ${range}`;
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
