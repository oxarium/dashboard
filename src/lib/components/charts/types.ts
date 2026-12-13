/** `null`: nothing measured at that time (the line has a gap there). */
export type ChartPoint = { at: string; value: number | null };
/** A stretch of time shaded behind the line ("Asleep"). `to: null` runs to the end. */
export type ChartBand = {
	from: string;
	to: string | null;
	label: string;
	tone: 'muted' | 'danger';
};
/** Something that happened at a time, drawn as a thin upright line ("Out of memory"). */
export type ChartMarker = { at: string; label: string; tone?: 'danger' };
