import type { ChartBand, ChartMarker } from './types';

export type PointNote = { text: string; danger: boolean };

/**
 * What explains the step `[from, from + step)`: the bands over it and the markers inside it.
 * Two of the same kind in one step (a database that woke twice in ten minutes) read as one
 * note with a count, so every note of a step is different.
 */
export function pointNotes(
	from: number,
	step: number,
	bands: readonly ChartBand[],
	markers: readonly ChartMarker[]
): PointNote[] {
	const to = from + step;
	const seen = new Map<string, { note: PointNote; count: number }>();
	const add = (text: string, danger: boolean) => {
		const key = `${danger ? '!' : ''}${text}`;
		const entry = seen.get(key);
		if (entry) entry.count++;
		else seen.set(key, { note: { text, danger }, count: 1 });
	};
	for (const band of bands) {
		const bandFrom = Date.parse(band.from);
		const bandTo = band.to === null ? Infinity : Date.parse(band.to);
		if (bandFrom < to && bandTo > from) add(band.label, band.tone === 'danger');
	}
	for (const marker of markers) {
		const at = Date.parse(marker.at);
		if (at >= from && at < to) add(marker.label, marker.tone === 'danger');
	}
	return [...seen.values()].map(({ note, count }) =>
		count > 1 ? { ...note, text: `${note.text} ×${count}` } : note
	);
}
