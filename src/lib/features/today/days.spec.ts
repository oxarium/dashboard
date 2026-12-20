import type { AuditEvent } from '#lib/api/types.js';
import { describe, expect, it } from 'vitest';
import { groupByDay, localDay } from './days';

// Moments are built from local fields, so the cases hold in whatever zone the tests run in.
const at = (day: number, hour: number, minute = 0) =>
	new Date(2026, 11, day, hour, minute).toISOString();
let seq = 0;
const event = (occurred_at: string, action = 'deployment.created', name = 'web'): AuditEvent =>
	({ id: `e${++seq}`, action, occurred_at, resource: { name } }) as unknown as AuditEvent;
const now = new Date(2026, 11, 19, 1, 30).getTime();

describe('groupByDay', () => {
	it('puts each event under its own local day, newest first', () => {
		const groups = groupByDay(
			[
				event(at(19, 0, 10)),
				event(at(18, 23, 50), 'service.updated'),
				event(at(18, 0, 5), 'domain.added'),
				event(at(17, 22, 0), 'variable.set')
			],
			now,
			8
		);
		expect(groups.map((g) => [g.kind, g.items.length])).toEqual([
			['today', 1],
			['yesterday', 2],
			['earlier', 1]
		]);
		expect(groups[2].key).toBe('2026-12-17');
	});

	it('moves the headings on at midnight with the clock it is given', () => {
		const events = [event(at(19, 23, 0))];
		expect(groupByDay(events, new Date(2026, 11, 19, 23, 59).getTime(), 8)[0].kind).toBe('today');
		expect(groupByDay(events, new Date(2026, 11, 20, 0, 1).getTime(), 8)[0].kind).toBe('yesterday');
		expect(groupByDay(events, new Date(2026, 11, 21, 0, 1).getTime(), 8)[0].kind).toBe('earlier');
	});

	it('counts a run of the same change only within one day', () => {
		const groups = groupByDay(
			[event(at(19, 1)), event(at(19, 0, 30)), event(at(18, 23, 30))],
			now,
			8
		);
		expect(groups.map((g) => g.items.map((i) => i.times))).toEqual([[2], [1]]);
	});

	it('shows at most `max` rows', () => {
		const events = [1, 2, 3].map((h) => event(at(19, 1, 20 - h), `a${h}`));
		expect(groupByDay(events, now, 2).flatMap((g) => g.items)).toHaveLength(2);
	});
});

describe('localDay', () => {
	it('names the local calendar day, not the UTC one', () => {
		expect(localDay(new Date(2026, 11, 19, 0, 10))).toBe('2026-12-19');
		expect(localDay(new Date(2026, 11, 18, 23, 59))).toBe('2026-12-18');
	});
});
