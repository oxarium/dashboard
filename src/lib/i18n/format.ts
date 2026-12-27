import { getLocale } from '#lib/paraglide/runtime.js';

const BCP47: Record<string, string> = { id: 'id-ID', en: 'en-GB' };
export const tag = () => BCP47[getLocale()] ?? 'id-ID';

const UNITS: [Intl.RelativeTimeFormatUnit, number][] = [
	['year', 365 * 24 * 3600],
	['month', 30 * 24 * 3600],
	['week', 7 * 24 * 3600],
	['day', 24 * 3600],
	['hour', 3600],
	['minute', 60],
	['second', 1]
];

/**
 * "5 menit yang lalu" / "dalam 3 hari". Seconds under 45 collapse to "now". `narrow` is the
 * short form for a column of times ("5 mnt lalu", "3 hr ago").
 */
export function relativeTime(
	iso: string,
	now: number = Date.now(),
	locale = tag(),
	style: 'long' | 'narrow' = 'long'
): string {
	const diffSeconds = Math.round((new Date(iso).getTime() - now) / 1000);
	const abs = Math.abs(diffSeconds);
	if (abs < 45) return new Intl.RelativeTimeFormat(locale, { numeric: 'auto' }).format(0, 'second');
	// The short form keeps its numbers ("1 wk ago"): "last wk" is not a word.
	const rtf = new Intl.RelativeTimeFormat(locale, {
		numeric: style === 'narrow' ? 'always' : 'auto',
		style
	});
	for (const [unit, seconds] of UNITS) {
		if (abs >= seconds || unit === 'second') {
			const value = Math.round(diffSeconds / seconds);
			// Indonesian's short day is "h", which reads as hours beside "jam": spell "hari".
			if (style === 'narrow' && unit === 'day' && locale.startsWith('id')) {
				const n = new Intl.NumberFormat(locale).format(Math.abs(value));
				return value < 0 ? `${n} hari lalu` : `dalam ${n} hari`;
			}
			return rtf.format(value, unit);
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

/** 12 400 → "12,4 rb" / "12.4K": for figures where the exact count does not matter. */
/** A server's count: it stops at 10 001, which means "more than 10 000" ("10.000+"). */
export const COUNT_CAP = 10_000;
export const countLabel = (count: number, locale = tag()): string =>
	count > COUNT_CAP ? `${formatNumber(COUNT_CAP, locale)}+` : formatNumber(count, locale);

export function compactNumber(value: number, locale = tag()): string {
	return new Intl.NumberFormat(locale, { notation: 'compact', maximumFractionDigits: 1 }).format(
		value
	);
}

/** "Rp 99.000". Rupiah has no cents in practice; other currencies keep their own digits. */
export function money(amount: number, currency: string, locale = tag()): string {
	return new Intl.NumberFormat(locale, {
		style: 'currency',
		currency,
		currencyDisplay: 'narrowSymbol',
		...(currency === 'IDR' ? { maximumFractionDigits: 0 } : {})
	}).format(amount);
}

/** "Rp 12,4 jt": totals on tiles. */
/**
 * A platform amount: whole minor units of its currency (platform-billing.md "Currencies": IDR
 * has none, USD has cents). `60000, 'IDR'` reads Rp 60.000 and `2000, 'USD'` reads $20; cents
 * show only when there are some.
 */
export function minorMoney(minor: number, currency: string, locale = tag()): string {
	const major = currency === 'USD' ? minor / 100 : minor;
	const whole = Number.isInteger(major);
	return new Intl.NumberFormat(locale, {
		style: 'currency',
		currency,
		currencyDisplay: 'narrowSymbol',
		...(whole ? { minimumFractionDigits: 0, maximumFractionDigits: 0 } : {})
	}).format(major);
}

export function compactMoney(amount: number, currency: string, locale = tag()): string {
	return new Intl.NumberFormat(locale, {
		style: 'currency',
		currency,
		currencyDisplay: 'narrowSymbol',
		notation: 'compact',
		maximumFractionDigits: 1
	}).format(amount);
}

/** A share between 0 and 1 as "3,2%". */
export function percentOf(value: number, locale = tag()): string {
	return new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: 1 }).format(
		value
	);
}

/**
 * Change against an earlier period as a signed percentage ("+12%"), or null when there is nothing
 * to compare with (a first period has no honest percentage).
 */
export function change(current: number, previous: number, locale = tag()): string | null {
	if (!Number.isFinite(current) || !Number.isFinite(previous) || previous <= 0) return null;
	return new Intl.NumberFormat(locale, {
		style: 'percent',
		maximumFractionDigits: 0,
		signDisplay: 'exceptZero'
	}).format((current - previous) / previous);
}

/** 83 000 ms → "1m 23s", 9 400 → "9s". */
export function duration(ms: number): string {
	const seconds = Math.max(0, Math.round(ms / 1000));
	const minutes = Math.floor(seconds / 60);
	return minutes > 0 ? `${minutes}m ${seconds % 60}s` : `${seconds}s`;
}

/** "html, db and uploads", in the reader's language. */
export const listOf = (names: string[], locale = tag()): string =>
	new Intl.ListFormat(locale).format(names);

/** Time of day ("14:03"), for something that happens within the day. */
export function timeOfDay(iso: string, locale = tag()): string {
	return new Intl.DateTimeFormat(locale, {
		hour: '2-digit',
		minute: '2-digit',
		hourCycle: 'h23'
	}).format(new Date(iso));
}

/** Time of day with seconds ("14:03:27"), for log lines. */
export function clock(iso: string, locale = tag()): string {
	return new Intl.DateTimeFormat(locale, {
		hour: '2-digit',
		minute: '2-digit',
		second: '2-digit',
		hourCycle: 'h23'
	}).format(new Date(iso));
}

/**
 * A formatter for times bucketed in a time zone of their own (a project's analytics days start at
 * its midnight, not the browser's). An unknown zone falls back to the browser's.
 */
export function inTimeZone(
	options: Intl.DateTimeFormatOptions,
	timeZone: string | undefined,
	locale = tag()
): (iso: string) => string {
	let format: Intl.DateTimeFormat;
	try {
		format = new Intl.DateTimeFormat(locale, { ...options, timeZone });
	} catch {
		format = new Intl.DateTimeFormat(locale, options);
	}
	return (iso) => format.format(new Date(iso));
}

/** "11 Dec": a day under a chart axis. */
export function dayMonth(iso: string, locale = tag()): string {
	return new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short' }).format(new Date(iso));
}

/** "Kam": a day under its bar. */
export function weekday(iso: string, locale = tag()): string {
	return new Intl.DateTimeFormat(locale, { weekday: 'short' }).format(new Date(iso));
}

/** "23 Des, 16.02": when something happened, so that rows of one day keep their order. */
export function dayTime(iso: string, locale = tag()): string {
	const date = new Date(iso);
	const day =
		date.getFullYear() === new Date().getFullYear()
			? dayMonth(iso, locale)
			: shortDate(iso, locale);
	return `${day}, ${timeOfDay(iso, locale)}`;
}

/** Since when something is so: "14:02", with the day once that was another one ("23 Dec, 16:02"). */
export function sinceTime(iso: string, locale = tag()): string {
	return new Date(iso).toDateString() === new Date().toDateString()
		? timeOfDay(iso, locale)
		: dayTime(iso, locale);
}
