import { overwriteGetLocale } from '#lib/paraglide/runtime.js';
import { beforeEach, describe, expect, it } from 'vitest';
import type { DataApiMetrics } from './api';
import { answerTime, apiGraphs } from './metrics';

const at = ['2026-12-13T10:00:00Z', '2026-12-13T10:10:00Z', '2026-12-13T10:20:00Z'];
const metrics = (over: Partial<DataApiMetrics> = {}): DataApiMetrics => ({
	environment_id: 'env',
	range: '24h',
	step_s: 600,
	at,
	requests: [600, null, 20],
	errors_4xx: [0, null, 4],
	errors_5xx: [0, null, 1],
	latency_p50_ms: [5, null, 10],
	latency_p95_ms: [20, null, 1500],
	totals: {
		requests: 620,
		errors_4xx: 4,
		errors_5xx: 1,
		latency_p50_ms: 5,
		latency_p95_ms: 30
	},
	...over
});

describe("the Data API's graphs", () => {
	beforeEach(() => overwriteGetLocale(() => 'en'));

	it('shows requests per minute, the time of the answers and the share of errors', () => {
		const [requests, time, errors] = apiGraphs(metrics());
		expect(requests?.hint).toBe('Per minute, 620 in all');
		// No answer in ten minutes: nobody asked, and there is no time to tell.
		expect(requests?.points.map((p) => p.value)).toEqual([60, 0, 2]);
		expect(time?.points.map((p) => p.value)).toEqual([20, null, 1500]);
		expect(time?.hint).toBe('95% within 30 ms');
		expect(errors?.points.map((p) => p.value)).toEqual([0, null, 25]);
		expect(errors?.format(25)).toBe('25%');
		expect(errors?.hint).toBe('4 refused, 1 failed');
	});

	it('leaves out what is not there: errors, and answers when nobody asked', () => {
		const none = [null, null, null];
		const quiet = metrics({
			requests: none,
			errors_4xx: none,
			errors_5xx: none,
			latency_p50_ms: none,
			latency_p95_ms: none,
			totals: {
				requests: 0,
				errors_4xx: 0,
				errors_5xx: 0,
				latency_p50_ms: null,
				latency_p95_ms: null
			}
		});
		expect(apiGraphs(quiet).map((g) => g.key)).toEqual(['api-requests']);
		const good = metrics({ totals: { ...metrics().totals, errors_4xx: 0, errors_5xx: 0 } });
		expect(apiGraphs(good).map((g) => g.key)).toEqual(['api-requests', 'api-time']);
	});

	it('writes a time as people read it', () => {
		expect([1, 750, 1000, 1500, 60_000].map(answerTime)).toEqual([
			'1 ms',
			'750 ms',
			'1 s',
			'1.5 s',
			'60 s'
		]);
	});
});
