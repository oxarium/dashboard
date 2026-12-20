import type { AuditEvent } from '#lib/api/types.js';

/** Which day heading a group sits under, counted in the viewer's own time zone. */
export type DayKind = 'today' | 'yesterday' | 'earlier';
export type DayItem = { event: AuditEvent; times: number };
export type DayGroup = { key: string; kind: DayKind; first: string; items: DayItem[] };

/** The local calendar day of a moment, e.g. "2026-12-19". */
export function localDay(at: Date | number | string): string {
	const d = new Date(at);
	const pad = (n: number) => String(n).padStart(2, '0');
	return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/**
 * Newest-first events under a heading per local day. A run of the same change to the same thing
 * on the same day is one item with a count. `now` is the same clock the relative times read, so a
 * heading and the times under it never disagree, and the headings move on at midnight.
 */
export function groupByDay(events: AuditEvent[], now: number, max: number): DayGroup[] {
	const items: DayItem[] = [];
	for (const event of events) {
		const last = items.at(-1);
		if (
			last &&
			last.event.action === event.action &&
			last.event.resource?.name === event.resource?.name &&
			localDay(last.event.occurred_at) === localDay(event.occurred_at)
		)
			last.times += 1;
		else items.push({ event, times: 1 });
	}

	const today = new Date(now);
	const todayKey = localDay(today);
	// The calendar day before, not now minus 24 h: a day can be 23 or 25 h long.
	const yesterdayKey = localDay(
		new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1)
	);

	const groups: DayGroup[] = [];
	for (const item of items.slice(0, max)) {
		const key = localDay(item.event.occurred_at);
		const group = groups.at(-1);
		if (group?.key === key) group.items.push(item);
		else
			groups.push({
				key,
				kind: key === todayKey ? 'today' : key === yesterdayKey ? 'yesterday' : 'earlier',
				first: item.event.occurred_at,
				items: [item]
			});
	}
	return groups;
}
