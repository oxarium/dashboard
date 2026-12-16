/**
 * A series with every bucket of its range. oxa-analytics answers only the buckets that have
 * events; a chart of 7 days with one busy day must still show the other 6 as zero. Buckets are
 * local times in the project's analytics time zone ("YYYY-MM-DDTHH:MM:SS", insights.md "Answers").
 */
import { isCount } from './format';

export type Interval = 'minute' | 'hour' | 'day' | 'month';

const STEP: Record<Exclude<Interval, 'month'>, number> = {
	minute: 60_000,
	hour: 3_600_000,
	day: 86_400_000
};

const parts = new Map<string, Intl.DateTimeFormat>();
function formatter(timeZone: string): Intl.DateTimeFormat {
	let f = parts.get(timeZone);
	if (!f) {
		f = new Intl.DateTimeFormat('en-US', {
			timeZone,
			hourCycle: 'h23',
			year: 'numeric',
			month: '2-digit',
			day: '2-digit',
			hour: '2-digit',
			minute: '2-digit'
		});
		parts.set(timeZone, f);
	}
	return f;
}

/** The bucket an instant falls in, as the API writes it. */
export function bucketOf(ms: number, interval: Interval, timeZone: string): string {
	const p = Object.fromEntries(
		formatter(timeZone)
			.formatToParts(ms)
			.map((x) => [x.type, x.value])
	);
	const day = interval === 'month' ? '01' : p.day;
	const hour = interval === 'minute' || interval === 'hour' ? p.hour : '00';
	const minute = interval === 'minute' ? p.minute : '00';
	return `${p.year}-${p.month}-${day}T${hour}:${minute}:00`;
}

/** The `count` buckets that end with the one `now` is in, oldest first. */
export function bucketsUntil(
	now: number,
	count: number,
	interval: Interval,
	timeZone: string
): string[] {
	const keys: string[] = [];
	if (interval === 'month') {
		const [year, month] = bucketOf(now, 'month', timeZone).split('-').map(Number);
		for (let i = count - 1; i >= 0; i--) {
			const m = year * 12 + (month - 1) - i;
			keys.push(`${Math.floor(m / 12)}-${String((m % 12) + 1).padStart(2, '0')}-01T00:00:00`);
		}
		return keys;
	}
	for (let i = count - 1; i >= 0; i--) {
		const key = bucketOf(now - i * STEP[interval], interval, timeZone);
		// A daylight-saving change can give one local bucket twice.
		if (keys.at(-1) !== key) keys.push(key);
	}
	return keys;
}

/**
 * `rows` with the missing buckets of the range added (`empty` makes one), in time order. A row
 * outside the range (an edge the API counted) is kept.
 */
export function dense<T extends Record<string, unknown>>(
	rows: T[],
	keys: string[],
	empty: (bucket: string) => T
): T[] {
	const have = new Map(rows.map((row) => [String(row.bucket), row]));
	const all = new Set([...keys, ...have.keys()]);
	return [...all].sort().map((bucket) => have.get(bucket) ?? empty(bucket));
}

const HOURS: Record<string, number> = {
	'24h': 24,
	'7d': 168,
	'30d': 720,
	'90d': 2160,
	'12mo': 8760
};

/** How many buckets one of the scope's ranges has at an interval. */
export function bucketCount(range: string, interval: Interval): number {
	const hours = HOURS[range] ?? 0;
	if (interval === 'month') return range === '12mo' ? 12 : 1;
	return interval === 'minute' ? hours * 60 : interval === 'hour' ? hours : hours / 24;
}

/**
 * A chart's points for one measure over the whole range: an empty bucket is 0 for a count and
 * a gap for a ratio or a time (nothing to average). Buckets are wall times of `timeZone`, so they
 * are drawn as UTC and formatted in UTC.
 */
export function chartPoints(
	rows: Record<string, unknown>[] | undefined,
	metric: string,
	at: { range: string; interval: Interval; timeZone: string; now?: number }
): { at: string; value: number | null }[] {
	if (!rows) return [];
	const keys = bucketsUntil(
		at.now ?? Date.now(),
		bucketCount(at.range, at.interval),
		at.interval,
		at.timeZone
	);
	const missing = isCount(metric) ? 0 : null;
	return dense<Record<string, unknown>>(rows, keys, (bucket) => ({ bucket })).map((row) => {
		const value = row[metric];
		return {
			at: `${String(row.bucket)}Z`,
			value: value === null || value === undefined ? missing : Number(value)
		};
	});
}
