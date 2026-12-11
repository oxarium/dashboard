import { getLocale } from '#lib/paraglide/runtime.js';

const BCP47: Record<string, string> = { id: 'id-ID', en: 'en-GB' };
const tag = () => BCP47[getLocale()] ?? 'id-ID';

const UNITS: [Intl.RelativeTimeFormatUnit, number][] = [
	['year', 365 * 24 * 3600],
	['month', 30 * 24 * 3600],
	['week', 7 * 24 * 3600],
	['day', 24 * 3600],
	['hour', 3600],
	['minute', 60],
	['second', 1]
];

/** "5 menit yang lalu" / "dalam 3 hari". Seconds under 45 collapse to "now". */
export function relativeTime(iso: string, now: number = Date.now(), locale = tag()): string {
	const diffSeconds = Math.round((new Date(iso).getTime() - now) / 1000);
	const abs = Math.abs(diffSeconds);
	const rtf = new Intl.RelativeTimeFormat(locale, { numeric: 'auto' });
	if (abs < 45) return rtf.format(0, 'second');
	for (const [unit, seconds] of UNITS) {
		if (abs >= seconds || unit === 'second') {
			return rtf.format(Math.round(diffSeconds / seconds), unit);
		}
	}
	return rtf.format(0, 'second');
}

/** Absolute date and time in the viewer's time zone, e.g. "11 Des 2026 15.04 WIB". */
export function dateTime(iso: string, locale = tag()): string {
	// dateStyle/timeStyle cannot be combined with timeZoneName (TypeError), so spell out the fields.
	return new Intl.DateTimeFormat(locale, {
		day: 'numeric',
		month: 'short',
		year: 'numeric',
		hour: '2-digit',
		minute: '2-digit',
		timeZoneName: 'short'
	}).format(new Date(iso));
}

export function shortDate(iso: string, locale = tag()): string {
	return new Intl.DateTimeFormat(locale, { dateStyle: 'medium' }).format(new Date(iso));
}

export function formatNumber(value: number, locale = tag()): string {
	return new Intl.NumberFormat(locale).format(value);
}
