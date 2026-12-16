import { compactNumber, formatNumber, percentOf } from '#lib/i18n/format.js';

/** Seconds as "1 m 05 s" or "42 s". */
export function seconds(value: number): string {
	const total = Math.round(value);
	if (total < 60) return `${total} s`;
	const minutes = Math.floor(total / 60);
	if (minutes < 60) return `${minutes} m ${String(total % 60).padStart(2, '0')} s`;
	return `${Math.floor(minutes / 60)} h ${String(minutes % 60).padStart(2, '0')} m`;
}

/** Ratios (0–1) of `bounce_rate` and `conversion_rate:<goal>`. */
const isRate = (metric: string) =>
	metric === 'bounce_rate' || metric.startsWith('conversion_rate:');

/** A metric's value in full, by what it measures. */
export function formatMetric(metric: string, value: number | string | null | undefined): string {
	if (value === null || value === undefined || value === '') return '–';
	const n = Number(value);
	if (!Number.isFinite(n)) return String(value);
	if (isRate(metric)) return percentOf(n);
	if (metric === 'engaged_seconds' || metric === 'session_seconds') return seconds(n);
	if (metric === 'cls_p75') return n.toFixed(2);
	if (metric.endsWith('_p75')) return `${formatNumber(Math.round(n))} ms`;
	// Minor units of mixed currencies: shown as a plain amount (`revenue:<currency>` per currency).
	if (metric === 'revenue' || metric.startsWith('revenue:')) return formatNumber(n / 100);
	if (metric === 'views_per_session') return n.toFixed(2);
	return formatNumber(n);
}

/** A metric's value on an axis. */
export function tickMetric(metric: string, value: number): string {
	if (isRate(metric)) return percentOf(value);
	if (metric === 'engaged_seconds' || metric === 'session_seconds') return `${Math.round(value)} s`;
	if (metric === 'revenue' || metric.startsWith('revenue:')) return compactNumber(value / 100);
	return compactNumber(value);
}

/** Whole counts: the chart's axis takes no fractions. */
export function isCount(metric: string): boolean {
	return (
		['visitors', 'sessions', 'pageviews', 'events', 'users', 'purchases'].includes(metric) ||
		metric.startsWith('events:') ||
		metric.startsWith('conversions:')
	);
}

/** "+12 %" against the earlier period; nothing when there is no earlier value to compare. */
export function delta(now: unknown, before: unknown): number | null {
	const a = Number(now);
	const b = Number(before);
	if (!Number.isFinite(a) || !Number.isFinite(b) || b === 0) return null;
	return (a - b) / b;
}
