/**
 * Believable figures of a project's Data API: people ask it while its database is awake, most in the
 * middle of the day; now and then somebody is refused, and once a day an answer fails.
 */
import type { components } from '#lib/api/schema-draft.js';
import type { MetricsRange } from '#lib/api/types.js';
import { asleepAt, load, METRICS_SPAN_S, METRICS_STEP, noise } from './database-metrics';
import type { MockDatabase } from './db';

type Metrics = components['schemas']['DataApiMetrics'];

/** The steps that the service counts an answer's time in: a time is the end of its step. */
const STEPS_MS = [1, 2, 3, 5, 7, 10, 15, 20, 30, 50, 75, 100, 150, 200, 300, 500, 750, 1000];
const stepOf = (ms: number) => STEPS_MS.find((end) => ms <= end) ?? 1000;

/** `since`: when the API was switched on; nobody asked before that. */
export function dataApiMetricsOf(
	database: MockDatabase,
	environmentId: string,
	range: MetricsRange,
	since: number,
	now = Date.now()
): Metrics {
	const step = METRICS_STEP[range];
	const points = METRICS_SPAN_S[range] / step;
	const last = Math.floor(now / 1000 / step) * step;
	const metrics: Metrics = {
		environment_id: environmentId,
		range,
		step_s: step as Metrics['step_s'],
		at: [],
		requests: [],
		errors_4xx: [],
		errors_5xx: [],
		latency_p50_ms: [],
		latency_p95_ms: [],
		totals: {
			requests: 0,
			errors_4xx: 0,
			errors_5xx: 0,
			latency_p50_ms: null,
			latency_p95_ms: null
		}
	};
	const slowest: number[] = [];
	const middle: number[] = [];
	for (let k = points - 1; k >= 0; k -= 1) {
		const t = (last - k * step) * 1000;
		metrics.at.push(new Date(t).toISOString());
		if (t + step * 1000 <= since || asleepAt(database, t, now)) {
			for (const key of [
				'requests',
				'errors_4xx',
				'errors_5xx',
				'latency_p50_ms',
				'latency_p95_ms'
			] as const)
				metrics[key].push(null);
			continue;
		}
		const busy = load(`${database.id}:api`, t);
		const luck = noise(`${database.id}:refused`, t);
		const requests = Math.round((4 + 90 * busy) * (step / 60));
		const refused = luck > 0.7 ? Math.round(requests * 0.03 * luck) : 0;
		const failed = luck > 0.985 ? 1 + Math.round(requests * 0.004) : 0;
		const p50 = stepOf(3 + 5 * busy);
		const p95 = stepOf(14 + 40 * busy * luck);
		metrics.requests.push(requests);
		metrics.errors_4xx.push(refused);
		metrics.errors_5xx.push(failed);
		metrics.latency_p50_ms.push(p50);
		metrics.latency_p95_ms.push(p95);
		metrics.totals.requests += requests;
		metrics.totals.errors_4xx += refused;
		metrics.totals.errors_5xx += failed;
		middle.push(p50);
		slowest.push(p95);
	}
	const typical = (list: number[]) =>
		list.length ? [...list].sort((a, b) => a - b)[Math.floor(list.length / 2)] : null;
	metrics.totals.latency_p50_ms = typical(middle);
	metrics.totals.latency_p95_ms = typical(slowest);
	return metrics;
}
