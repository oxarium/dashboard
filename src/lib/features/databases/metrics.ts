// A database's metrics (OB-01) for its graphs: points per series, the shaded states, the event
// markers, and one or two sentences that say how it is doing without reading a chart.
import type { DatabaseMetrics, MetricsRange } from '#lib/api/types.js';
import type { ChartBand, ChartMarker, ChartPoint } from '#lib/components/charts/types.js';
import { bytes } from '#lib/features/fleet/units.js';
import { formatNumber, inTimeZone, percentOf } from '#lib/i18n/format.js';
import { m } from '#lib/paraglide/messages.js';
import { annotationLine, ANNOTATION_KIND } from './annotations';

export const METRICS_RANGES = ['1h', '24h', '7d', '30d'] as const satisfies readonly MetricsRange[];

type Series = (number | null)[];

/** One graph of the health card; all of them stand over the same time. */
export type HealthGraph = {
	key: string;
	name: string;
	hint: string;
	points: ChartPoint[];
	format: (value: number) => string;
	tick?: (value: number) => string;
	integer?: boolean;
	binary?: boolean;
	ceiling?: { value: number; label: string };
};

/** Values aligned with `at`, optionally scaled (CPU as a share of its limit, per minute…). */
export function pointsOf(
	at: string[],
	series: Series,
	scale: (value: number) => number = (v) => v
): ChartPoint[] {
	return at.map((time, i) => {
		const value = series[i];
		return { at: time, value: value === null || value === undefined ? null : scale(value) };
	});
}

/** A count in a bucket → per minute, so the number reads the same at every range. */
export const perMinute = (metrics: Pick<DatabaseMetrics, 'step_s'>) => (count: number) =>
	(count * 60) / metrics.step_s;

/** Asleep and failed stretches, shaded behind every graph; running needs no shade. */
export function stateBands(metrics: Pick<DatabaseMetrics, 'states'>): ChartBand[] {
	return metrics.states.flatMap((span): ChartBand[] => {
		if (span.state === 'asleep')
			return [{ from: span.from, to: span.to, label: m.db_graph_asleep(), tone: 'muted' }];
		if (span.state === 'failed' || span.state === 'stopped')
			return [{ from: span.from, to: span.to, label: m.db_graph_down(), tone: 'danger' }];
		return [];
	});
}

/** Annotations as markers. Wakes are left out: the asleep shading already shows each one. */
export function annotationMarkers(metrics: Pick<DatabaseMetrics, 'annotations'>): ChartMarker[] {
	return (metrics.annotations ?? [])
		.filter((a) => a.kind !== 'wake')
		.map((a) => ({
			at: a.at,
			label: annotationLine(a),
			tone: ANNOTATION_KIND[a.kind].danger ? 'danger' : undefined
		}));
}

/** Axis and tooltip times: clock times for 1h and 24h, days for longer. */
export function timeLabels(range: MetricsRange, timeZone?: string) {
	const clock: Intl.DateTimeFormatOptions = {
		hour: '2-digit',
		minute: '2-digit',
		hourCycle: 'h23'
	};
	const short = range === '1h' || range === '24h';
	return {
		when: inTimeZone(short ? clock : { day: 'numeric', month: 'short' }, timeZone),
		whenLong: inTimeZone({ day: 'numeric', month: 'short', ...clock }, timeZone)
	};
}

const measured = (series: Series) => series.filter((v): v is number => v !== null);
const peak = (series: Series) => Math.max(0, ...measured(series));
const mean = (series: Series) => {
	const values = measured(series);
	return values.length ? values.reduce((a, b) => a + b, 0) / values.length : 0;
};
const latest = (series: Series) => measured(series).at(-1);

export type HealthNote = { tone: 'ok' | 'muted' | 'warning' | 'danger'; text: string };

/**
 * How the database did over the range, most important first: asleep or down now, ran out of
 * memory, close to a limit; otherwise one line that it is comfortable. At most three.
 */
export function healthNotes(
	metrics: DatabaseMetrics,
	{ time = inTimeZone({ hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }, undefined) } = {}
): HealthNote[] {
	const notes: HealthNote[] = [];
	const { limits } = metrics;
	const now = metrics.states.at(-1);
	if (now && now.to === null && now.state === 'asleep') {
		const wake = latest(metrics.wake_p95_ms);
		notes.push({
			tone: 'muted',
			text:
				wake === undefined
					? m.db_health_asleep({ time: time(now.from) })
					: m.db_health_asleep_wake({
							time: time(now.from),
							seconds: formatNumber(Math.max(0.1, Math.round(wake / 100) / 10))
						})
		});
	} else if (now && now.to === null && (now.state === 'failed' || now.state === 'stopped')) {
		notes.push({ tone: 'danger', text: m.db_health_down({ time: time(now.from) }) });
	}

	const ooms = (metrics.annotations ?? []).filter((a) => a.kind === 'oom').length;
	if (ooms > 0) notes.push({ tone: 'danger', text: m.db_health_oom({ count: ooms }) });

	const memoryPeak = peak(metrics.memory_bytes);
	if (ooms === 0 && limits.memory_bytes > 0 && memoryPeak >= 0.9 * limits.memory_bytes) {
		notes.push({
			tone: 'warning',
			text: m.db_health_memory_high({ peak: bytes(memoryPeak), limit: bytes(limits.memory_bytes) })
		});
	}
	const cpuMean = limits.cpu_millis > 0 ? mean(metrics.cpu_millis) / limits.cpu_millis : 0;
	if (cpuMean >= 0.8)
		notes.push({ tone: 'warning', text: m.db_health_cpu_high({ share: percentOf(cpuMean) }) });
	const size = latest(metrics.size_bytes);
	if (size !== undefined && limits.quota_bytes > 0 && size >= 0.85 * limits.quota_bytes) {
		notes.push({
			tone: 'warning',
			text: m.db_health_storage_high({
				share: percentOf(size / limits.quota_bytes),
				size: bytes(size),
				quota: bytes(limits.quota_bytes)
			})
		});
	}

	const anything = measured(metrics.cpu_millis).length + measured(metrics.memory_bytes).length > 0;
	if (!anything && notes.length === 0) return [{ tone: 'muted', text: m.db_health_no_data() }];
	if (anything && !notes.some((n) => n.tone === 'danger' || n.tone === 'warning')) {
		notes.push({
			tone: 'ok',
			text: m.db_health_ok({
				cpu: percentOf(cpuMean),
				memory: percentOf(limits.memory_bytes > 0 ? memoryPeak / limits.memory_bytes : 0)
			})
		});
	}
	return notes.slice(0, 3);
}
