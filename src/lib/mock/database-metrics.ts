/**
 * Believable database metrics for the mock (OB-01): a daily rhythm of load, databases that sleep
 * at night and wake in the morning, memory that climbs to its limit before a recorded OOM kill,
 * and storage that grows slowly. The same database and time always give the same numbers.
 */
import type { DatabaseAnnotation, DatabaseMetrics, MetricsRange } from '#lib/api/types.js';
import type { MockDatabase } from './db';

export const METRICS_STEP: Record<MetricsRange, number> = {
	'1h': 60,
	'24h': 600,
	'7d': 3600,
	'30d': 3600
};
export const METRICS_SPAN_S: Record<MetricsRange, number> = {
	'1h': 3600,
	'24h': 86_400,
	'7d': 7 * 86_400,
	'30d': 30 * 86_400
};
const HOUR = 3_600_000;

/** A steady pseudo-random number in [0, 1) from a string and a time. */
export function noise(seed: string, t: number): number {
	let hash = 2166136261;
	for (const char of `${seed}:${Math.floor(t / 60_000)}`) {
		hash ^= char.charCodeAt(0);
		hash = Math.imul(hash, 16777619) >>> 0;
	}
	return (hash % 10_000) / 10_000;
}

/** Load between 0 and 1: busy in the Jakarta day (01:00–11:00 UTC), quiet at night. */
export function load(seed: string, t: number): number {
	const hour = new Date(t).getUTCHours() + new Date(t).getUTCMinutes() / 60;
	const day = Math.max(0, Math.sin(((hour - 0.5) / 12) * Math.PI));
	return Math.min(1, 0.15 + 0.6 * day + 0.15 * noise(seed, t));
}

/** A sleeping (free) database is asleep from 13:00 to 23:00 UTC, and now if it sleeps now. */
export function asleepAt(database: MockDatabase, t: number, now: number): boolean {
	if (database.sleep_after_s === null) return false;
	if (database.status === 'sleeping' && t >= now - 40 * 60_000) return true;
	const hour = new Date(t).getUTCHours();
	return hour >= 13 && hour < 23;
}

export function metricsOf(
	database: MockDatabase,
	range: MetricsRange,
	annotations: DatabaseAnnotation[],
	now = Date.now()
): DatabaseMetrics {
	const step = METRICS_STEP[range];
	const points = METRICS_SPAN_S[range] / step;
	const last = Math.floor(now / 1000 / step) * step;
	const first = last - (points - 1) * step;
	const created = Date.parse(database.created_at);
	const ooms = annotations.filter((a) => a.kind === 'oom').map((a) => Date.parse(a.at));
	const down = database.status === 'failed' ? now - 30 * 60_000 : Infinity;

	const at: string[] = [];
	const series = {
		cpu: [] as (number | null)[],
		memory: [] as (number | null)[],
		connections: [] as (number | null)[],
		transactions: [] as (number | null)[],
		wakes: [] as (number | null)[],
		wake: [] as (number | null)[],
		size: [] as (number | null)[]
	};
	const states: DatabaseMetrics['states'] = [];
	let previous: string | undefined;
	for (let k = 0; k < points; k += 1) {
		const t = (first + k * step) * 1000;
		at.push(new Date(t).toISOString());
		const state =
			t + step * 1000 <= created
				? undefined
				: t >= down
					? 'failed'
					: asleepAt(database, t, now)
						? 'asleep'
						: 'running';
		if (state && state !== previous) {
			const end = states.at(-1);
			if (end) end.to = new Date(t).toISOString();
			states.push({ from: new Date(Math.max(t, created)).toISOString(), to: null, state });
		}
		const woke = state === 'running' && previous === 'asleep';
		previous = state;
		if (state !== 'running') {
			for (const s of Object.values(series)) s.push(null);
			continue;
		}
		const busy = load(database.id, t);
		// Memory climbs to its limit in the half hour before an OOM kill, then starts low again. A
		// bucket holding the kill shows the peak, whatever the step.
		const killed = ooms.some((o) => o >= t && o < t + step * 1000);
		const toOom = ooms.map((o) => o - t).find((d) => d >= 0 && d < 30 * 60_000);
		const sinceOom = ooms.map((o) => t - o).find((d) => d >= 0 && d < 2 * HOUR);
		const memoryShare = killed
			? 0.98
			: toOom !== undefined
				? 0.98 - (toOom / (30 * 60_000)) * 0.3
				: sinceOom !== undefined
					? 0.3 + (sinceOom / (2 * HOUR)) * 0.15
					: 0.42 + 0.18 * busy;
		series.cpu.push(Math.round(database.cpu_millis * (0.04 + 0.32 * busy)));
		series.memory.push(Math.round(database.memory_bytes * memoryShare));
		series.connections.push(Math.max(1, Math.round(2 + 9 * busy)));
		series.transactions.push(Math.round((25 + 160 * busy) * (step / 60)));
		series.wakes.push(woke ? 1 : 0);
		series.wake.push(woke ? Math.round(450 + 500 * noise(database.id, t)) : null);
		const age = Math.max(0, (now - t) / HOUR);
		series.size.push(Math.round(database.size_bytes * Math.max(0.6, 1 - age * 0.0004)));
	}

	return {
		database_id: database.id,
		range,
		step_s: step as DatabaseMetrics['step_s'],
		at,
		limits: {
			cpu_millis: database.cpu_millis,
			memory_bytes: database.memory_bytes,
			quota_bytes: database.quota_bytes
		},
		cpu_millis: series.cpu,
		memory_bytes: series.memory,
		connections: series.connections,
		transactions: series.transactions,
		wakes: series.wakes,
		wake_p95_ms: series.wake,
		size_bytes: series.size,
		states,
		annotations
	};
}
