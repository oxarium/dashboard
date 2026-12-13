import type { DatabaseMetrics } from '#lib/api/types.js';
import { overwriteGetLocale } from '#lib/paraglide/runtime.js';
import { beforeEach, describe, expect, it } from 'vitest';
import { annotationMarkers, healthNotes, perMinute, pointsOf, stateBands } from './metrics';

const MIB = 1024 ** 2;
const at = ['2026-12-13T10:00:00Z', '2026-12-13T10:10:00Z', '2026-12-13T10:20:00Z'];

function metrics(over: Partial<DatabaseMetrics> = {}): DatabaseMetrics {
	return {
		database_id: 'db',
		range: '24h',
		step_s: 600,
		at,
		limits: { cpu_millis: 1000, memory_bytes: 256 * MIB, quota_bytes: 1024 * MIB },
		cpu_millis: [100, 200, 300],
		memory_bytes: [100 * MIB, 120 * MIB, 128 * MIB],
		connections: [1, 2, 3],
		transactions: [600, 1200, null],
		wakes: [0, 0, 0],
		wake_p95_ms: [null, null, null],
		size_bytes: [10 * MIB, 10 * MIB, 11 * MIB],
		states: [{ from: at[0], to: null, state: 'running' }],
		annotations: [],
		...over
	};
}
const time = (iso: string) => iso.slice(11, 16);

describe('database metrics', () => {
	beforeEach(() => overwriteGetLocale(() => 'en'));

	it('turns series into points, with gaps and per-minute rates', () => {
		const m = metrics();
		expect(pointsOf(m.at, m.transactions, perMinute(m)).map((p) => p.value)).toEqual([
			60,
			120,
			null
		]);
	});

	it('shades asleep and down stretches and leaves wakes off the markers', () => {
		const m = metrics({
			states: [
				{ from: at[0], to: at[1], state: 'asleep' },
				{ from: at[1], to: at[2], state: 'running' },
				{ from: at[2], to: null, state: 'failed' }
			],
			annotations: [
				{ at: at[1], kind: 'wake', summary: 'Woke up', detail: {} },
				{ at: at[2], kind: 'oom', summary: 'Postgres was killed', detail: {} }
			]
		});
		expect(stateBands(m).map((b) => [b.label, b.tone])).toEqual([
			['Asleep', 'muted'],
			['Not running', 'danger']
		]);
		expect(annotationMarkers(m)).toEqual([
			{ at: at[2], label: 'Out of memory: Postgres was killed', tone: 'danger' }
		]);
	});

	it('says it runs comfortably when nothing is near a limit', () => {
		expect(healthNotes(metrics(), { time })).toEqual([
			{
				tone: 'ok',
				text: 'Running comfortably: CPU averaged 20% of its limit and memory peaked at 50%.'
			}
		]);
	});

	it('puts asleep, out of memory and a full disk first', () => {
		const notes = healthNotes(
			metrics({
				states: [{ from: at[1], to: null, state: 'asleep' }],
				wake_p95_ms: [null, 840, null],
				size_bytes: [null, 900 * MIB, null],
				annotations: [{ at: at[0], kind: 'oom', summary: 'killed', detail: {} }]
			}),
			{ time }
		);
		expect(notes.map((n) => n.tone)).toEqual(['muted', 'danger', 'warning']);
		expect(notes[0]?.text).toBe(
			'Asleep since 10:10. It wakes on the next connection, which took about 0.8 s last time.'
		);
		expect(notes[2]?.text).toBe('Storage is 87.9% full (900 MiB of 1 GiB).');
	});

	it('warns before memory runs out, and says when nothing was measured', () => {
		const high = healthNotes(metrics({ memory_bytes: [null, 240 * MIB, 200 * MIB] }), { time });
		expect(high).toEqual([
			{ tone: 'warning', text: 'Memory came close to its limit: peak 240 MiB of 256 MiB.' }
		]);
		const none = metrics({ cpu_millis: [null, null, null], memory_bytes: [null, null, null] });
		expect(healthNotes(none, { time })).toEqual([
			{ tone: 'muted', text: 'Nothing measured in this period yet.' }
		]);
	});
});
