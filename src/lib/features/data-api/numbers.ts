import type { ChartPoint } from '#lib/components/charts/types.js';
import { formatNumber, tag } from '#lib/i18n/format.js';
import type { DataApiMetrics } from './api';

/** More bars than this touch each other on a phone. */
const BARS = 60;

/**
 * Counts add up: with many points each bar holds the same number of them, counted back from the
 * newest. `step_s`: how long one bar stands for.
 */
export function barsOf(
	metrics: Pick<DataApiMetrics, 'at' | 'step_s'>,
	series: (number | null)[]
): { points: ChartPoint[]; step_s: number } {
	const each = Math.max(1, Math.ceil(metrics.at.length / BARS));
	const points: ChartPoint[] = [];
	for (let end = metrics.at.length; end > 0; end -= each) {
		const start = Math.max(0, end - each);
		const counts = series.slice(start, end).filter((count) => count !== null);
		points.unshift({
			at: metrics.at[start]!,
			value: counts.length ? counts.reduce((sum, count) => sum + count, 0) : null
		});
	}
	return { points, step_s: each * metrics.step_s };
}

/** 48 → "48 ms", 1240 → "1,2 s". */
export const milliseconds = (ms: number): string =>
	ms < 1000 ? `${formatNumber(Math.round(ms))} ms` : `${formatNumber(Math.round(ms / 100) / 10)} s`;

/** "30 menit", "3 jam", and "menit" or "jam" for a single one: what a point stands for. */
export function stepText(step_s: number, locale = tag()): string {
	const hours = step_s % 3600 === 0;
	const count = step_s / (hours ? 3600 : 60);
	const format = new Intl.NumberFormat(locale, {
		style: 'unit',
		unit: hours ? 'hour' : 'minute',
		unitDisplay: 'long'
	});
	return count === 1
		? (format.formatToParts(1).find((part) => part.type === 'unit')?.value ?? format.format(1))
		: format.format(count);
}

/** "10.30 – 11.00", with its day where the range has several: the time one point covers. */
export function spanText(step_s: number, days: boolean, locale = tag()): (at: string) => string {
	const format = new Intl.DateTimeFormat(locale, {
		...(days ? { day: 'numeric', month: 'short' } : {}),
		hour: '2-digit',
		minute: '2-digit',
		hourCycle: 'h23'
	});
	return (at) => {
		const from = Date.parse(at);
		return format.formatRange(from, from + step_s * 1000);
	};
}
