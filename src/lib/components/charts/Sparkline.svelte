<script lang="ts">
	/**
	 * A trend in the space of a word: no axes, no numbers (the figure next to it carries the
	 * value). Decorative, so hidden from assistive technology. The last point is marked.
	 */
	let {
		values,
		width = 96,
		height = 28,
		class: className = ''
	}: { values: number[]; width?: number; height?: number; class?: string } = $props();

	const PAD = 4;
	const points = $derived.by(() => {
		if (values.length < 2) return [];
		const max = Math.max(...values, 1);
		const min = Math.min(...values, 0);
		const span = max - min || 1;
		const step = (width - PAD * 2) / (values.length - 1);
		return values.map((value, i) => ({
			x: PAD + i * step,
			y: PAD + (1 - (value - min) / span) * (height - PAD * 2)
		}));
	});
	const line = $derived(points.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' '));
	const last = $derived(points.at(-1));
</script>

{#if last}
	<svg {width} {height} viewBox="0 0 {width} {height}" class={className} aria-hidden="true">
		<polyline
			points={line}
			fill="none"
			stroke="var(--gray-8)"
			stroke-width="1.5"
			stroke-linejoin="round"
			stroke-linecap="round"
		/>
		<circle
			cx={last.x}
			cy={last.y}
			r="3"
			fill="var(--chart-1)"
			stroke="var(--card)"
			stroke-width="2"
		/>
	</svg>
{/if}
