/**
 * Believable numbers of a project's Data API: production's address is used in the rhythm of the day,
 * nobody comes for minutes at night, a few requests are refused, and one evening the database did
 * not keep up. Nobody has called a preview's address.
 */
import type { DataApiMetrics, MetricsRange } from '#lib/features/data-api/api.js';
import type { MockEnvironment } from './db';
import { load, METRICS_STEP, noise, SPAN_S } from './database-metrics';

/** The server knows how long an answer took by these steps only: each value is the end of one. */
const STEPS_MS = [5, 7, 10, 15, 20, 30, 50, 75, 100, 150, 200, 300, 500, 750, 1000, 2000, 5000];
const stepOf = (ms: number) => STEPS_MS.find((step) => ms <= step) ?? 5000;

const sum = (values: (number | null)[]) => values.reduce<number>((all, n) => all + (n ?? 0), 0);

export function trafficOf(
	environment: MockEnvironment,
	range: MetricsRange,
	now = Date.now()
): DataApiMetrics {
	const step = METRICS_STEP[range];
	const points = SPAN_S[range] / step;
	const last = Math.floor(now / 1000 / step) * step;
	const at: string[] = [];
	const series = {
		requests: [] as (number | null)[],
		errors_4xx: [] as (number | null)[],
		errors_5xx: [] as (number | null)[],
		latency_p50_ms: [] as (number | null)[],
		latency_p95_ms: [] as (number | null)[]
	};
	for (let k = points - 1; k >= 0; k -= 1) {
		const t = (last - k * step) * 1000;
		at.push(new Date(t).toISOString());
		const busy = load(environment.id, t);
		const chance = noise(`${environment.id}:traffic`, t);
		// At night whole minutes pass without a request; an hour does not.
		const quiet = environment.kind !== 'production' || (step < 3600 && busy < 0.25 && chance < 0.4);
		if (quiet) {
			for (const list of Object.values(series)) list.push(null);
			continue;
		}
		const requests = Math.max(1, Math.round((step / 60) * (3 + 55 * busy * (0.7 + 0.6 * chance))));
		// An hour three days ago, and a while today: too few connections for what came.
		const hours = (now - t) / 3_600_000;
		const strained = (hours >= 70 && hours < 71) || (hours >= 5 && hours < 5.4);
		series.requests.push(requests);
		series.errors_4xx.push(Math.round(requests * (0.01 + 0.02 * chance)));
		series.errors_5xx.push(strained ? Math.round(requests * 0.06) : 0);
		series.latency_p50_ms.push(stepOf(strained ? 40 : 6 + 6 * busy));
		series.latency_p95_ms.push(stepOf(strained ? 900 : 18 + 50 * busy * chance));
	}
	const slow = series.latency_p95_ms.filter((ms) => ms !== null).sort((a, b) => a - b);
	const requests = sum(series.requests);
	return {
		environment_id: environment.id,
		range,
		step_s: step as DataApiMetrics['step_s'],
		at,
		...series,
		totals: {
			requests,
			errors_4xx: sum(series.errors_4xx),
			errors_5xx: sum(series.errors_5xx),
			latency_p50_ms: requests > 0 ? 10 : null,
			latency_p95_ms: slow[Math.floor(slow.length * 0.6)] ?? null
		}
	};
}
