import { pointsOf, perMinute, type HealthGraph } from '#lib/features/databases/metrics.js';
import { compactNumber, formatNumber, percentOf } from '#lib/i18n/format.js';
import { m } from '#lib/paraglide/messages.js';
import type { DataApiMetrics } from './api';

/** An answer's time: "50 ms", and from a second on "1.5 s". */
export const answerTime = (ms: number) =>
	ms < 1000 ? `${formatNumber(ms)} ms` : `${formatNumber(Math.round(ms / 100) / 10)} s`;

/**
 * The Data API beside its database: how much was asked, and how long the answers took. Errors have
 * a graph once there are any.
 */
export function apiGraphs(metrics: DataApiMetrics): HealthGraph[] {
	const { at, totals } = metrics;
	// Nothing was counted where nobody asked.
	const requests = metrics.requests.map((n) => n ?? 0);
	const graphs: HealthGraph[] = [
		{
			key: 'api-requests',
			name: m.data_api_graph_requests(),
			hint: m.data_api_graph_requests_hint({ total: formatNumber(totals.requests) }),
			points: pointsOf(at, requests, perMinute(metrics)),
			format: (v) => formatNumber(Math.round(v * 10) / 10),
			tick: compactNumber
		}
	];
	if (totals.latency_p95_ms !== null)
		graphs.push({
			key: 'api-time',
			name: m.data_api_graph_time(),
			hint: m.data_api_graph_time_hint({
				share: percentOf(0.95),
				time: answerTime(totals.latency_p95_ms)
			}),
			points: pointsOf(at, metrics.latency_p95_ms),
			format: answerTime
		});
	if (totals.errors_4xx + totals.errors_5xx > 0)
		graphs.push({
			key: 'api-errors',
			name: m.data_api_graph_errors(),
			hint: m.data_api_graph_errors_hint({
				refused: formatNumber(totals.errors_4xx),
				failed: formatNumber(totals.errors_5xx)
			}),
			points: at.map((time, i) => ({
				at: time,
				value: requests[i]
					? (100 * ((metrics.errors_4xx[i] ?? 0) + (metrics.errors_5xx[i] ?? 0))) / requests[i]
					: null
			})),
			format: (v) => percentOf(v / 100)
		});
	return graphs;
}
