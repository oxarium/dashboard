/** A y-axis that ends on a round number: `{ max, ticks }` with 0 first. */
export function niceScale(
	highest: number,
	options: { ticks?: number; integer?: boolean; binary?: boolean } = {}
): { max: number; ticks: number[] } {
	const wanted = options.ticks ?? 4;
	if (!(highest > 0)) return { max: 1, ticks: [0, 1] };
	const rough = highest / wanted;
	// Bytes: steps of 1, 2, 4 … 512 KiB/MiB/GiB, so ticks read 256 MiB, 512 MiB, 1 GiB.
	if (options.binary) {
		const unit = 1024 ** Math.max(0, Math.floor(Math.log(rough) / Math.log(1024)));
		const step = unit * 2 ** Math.max(0, Math.ceil(Math.log2(rough / unit) - 1e-9));
		const count = Math.max(1, Math.ceil(highest / step - 1e-9));
		const ticks = Array.from({ length: count + 1 }, (_, i) => i * step);
		return { max: ticks.at(-1) ?? step, ticks };
	}
	const magnitude = 10 ** Math.floor(Math.log10(rough));
	let step = [1, 2, 2.5, 5, 10].map((factor) => factor * magnitude).find((s) => s >= rough);
	step ??= 10 * magnitude;
	// Counts have no halves.
	if (options.integer) step = Math.max(1, Math.ceil(step));
	const count = Math.max(1, Math.ceil(highest / step - 1e-9));
	const ticks = Array.from({ length: count + 1 }, (_, i) => roundTo(i * step, magnitude));
	return { max: ticks.at(-1) ?? step, ticks };
}

/** Removes binary noise such as 0.30000000000000004 from a tick. */
function roundTo(value: number, magnitude: number): number {
	const digits = Math.max(0, 2 - Math.floor(Math.log10(magnitude)));
	return Number(value.toFixed(Math.min(digits, 12)));
}

/** Which points get a label under the axis: evenly spread, the newest included. */
export function labelIndexes(count: number, room: number): number[] {
	if (count <= 0) return [];
	if (count === 1) return [0];
	// Even steps counted back from the newest point, so the gaps are all alike (9, 11, 13, 15 Dec,
	// never 9, 10, 12, 13): the newest point is always labelled, the oldest when a step lands on it.
	const labels = Math.max(2, Math.min(count, Math.floor(room)));
	const step = Math.ceil((count - 1) / (labels - 1));
	const indexes: number[] = [];
	for (let i = count - 1; i >= 0; i -= step) indexes.unshift(i);
	return indexes;
}
