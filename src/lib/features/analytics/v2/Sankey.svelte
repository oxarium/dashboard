<script lang="ts">
	import { formatNumber } from '#lib/i18n/format.js';
	import { m } from '#lib/paraglide/messages.js';
	import type { PathEdge, PathNode } from './api';
	import { nodeLabel } from './labels';

	/**
	 * Where sessions go from one page or event, step by step: one column per step, a node per
	 * place, ribbons as wide as the sessions that took them. One hue; the node and its number
	 * carry the meaning, so nothing depends on the colour. The same numbers are in the table
	 * that goes with it.
	 */
	let {
		from,
		sessions,
		edges,
		direction
	}: { from: PathNode; sessions: number; edges: PathEdge[]; direction: 'next' | 'previous' } =
		$props();

	const HEIGHT = 340;
	const NODE = 10;
	const GAP = 10;
	// Room after the last column: 22 monospace characters at 11.5 px, the gap and the count.
	const LABEL = 190;
	let width = $state(0);
	let hovered = $state<number | null>(null);

	const key = (node: PathNode) => JSON.stringify(node);

	type Place = {
		key: string;
		node: PathNode;
		value: number;
		y: number;
		h: number;
		out: number;
		in: number;
	};
	const layout = $derived.by(() => {
		const steps = Math.max(1, ...edges.map((e) => e.step));
		const columns: Place[][] = [
			[{ key: key(from), node: from, value: sessions, y: 0, h: 0, out: 0, in: 0 }]
		];
		for (let s = 1; s <= steps; s++) {
			const places: Record<string, Place> = {};
			for (const edge of edges.filter((e) => e.step === s)) {
				const k = key(edge.to);
				const place = places[k] ?? {
					key: k,
					node: edge.to,
					value: 0,
					y: 0,
					h: 0,
					out: 0,
					in: 0
				};
				place.value += edge.sessions;
				places[k] = place;
			}
			columns.push(Object.values(places).sort((a, b) => b.value - a.value));
		}
		const most = Math.max(...columns.map((col) => col.length));
		const total = Math.max(1, ...columns.map((col) => col.reduce((sum, p) => sum + p.value, 0)));
		const scale = (HEIGHT - GAP * (most - 1)) / total;
		for (const col of columns) {
			let y = 0;
			for (const place of col) {
				place.h = Math.max(2, place.value * scale);
				place.y = y;
				y += place.h + GAP;
			}
		}
		const usable = Math.max(0, width - LABEL - NODE);
		const x = (s: number) => (direction === 'next' ? s : steps - s) * (usable / steps);
		const ribbons = edges
			.toSorted((a, b) => a.step - b.step || b.sessions - a.sessions)
			.map((edge, i) => {
				const source = columns[edge.step - 1]?.find((p) => p.key === key(edge.from));
				const target = columns[edge.step]?.find((p) => p.key === key(edge.to));
				if (!source || !target) return null;
				const thick = Math.max(1, edge.sessions * scale);
				const sy = source.y + source.out + thick / 2;
				const ty = target.y + target.in + thick / 2;
				source.out += thick;
				target.in += thick;
				const flip = direction === 'previous';
				const x0 = flip ? x(edge.step - 1) : x(edge.step - 1) + NODE;
				const x1 = flip ? x(edge.step) + NODE : x(edge.step);
				const mid = (x0 + x1) / 2;
				return { i, edge, thick, d: `M${x0},${sy} C${mid},${sy} ${mid},${ty} ${x1},${ty}` };
			})
			.filter((r) => r !== null);
		return { columns, x, ribbons, steps };
	});
	const shorten = (text: string) => (text.length > 22 ? `${text.slice(0, 21)}…` : text);
</script>

<div bind:clientWidth={width} class="w-full">
	{#if width > 0}
		<svg
			{width}
			height={HEIGHT + 4}
			viewBox="0 -2 {width} {HEIGHT + 4}"
			role="img"
			aria-label={m.av2_paths_chart({ count: formatNumber(sessions) })}
			data-testid="paths-sankey"
		>
			<g>
				{#each layout.ribbons as ribbon (ribbon.i)}
					<path
						d={ribbon.d}
						fill="none"
						stroke="var(--chart-1)"
						stroke-width={ribbon.thick}
						stroke-opacity={hovered === null ? 0.28 : hovered === ribbon.i ? 0.6 : 0.12}
						role="presentation"
						onpointerenter={() => (hovered = ribbon.i)}
						onpointerleave={() => (hovered = null)}
					>
						<title>
							{nodeLabel(ribbon.edge.from)} → {nodeLabel(ribbon.edge.to)}: {formatNumber(
								ribbon.edge.sessions
							)}
						</title>
					</path>
				{/each}
			</g>
			{#each layout.columns as column, s (s)}
				{#each column as place (place.key)}
					{@const x = layout.x(s)}
					<rect
						{x}
						y={place.y}
						width={NODE}
						height={place.h}
						rx="2"
						fill={place.node === null ? 'var(--gray-8)' : 'var(--chart-1)'}
					/>
					<text
						x={x + NODE + 6}
						y={place.y + Math.min(place.h / 2, 14)}
						dominant-baseline="middle"
						class="fill-[var(--gray-12)] stroke-sheet [stroke-width:3px] text-[11.5px] [paint-order:stroke] [stroke-linejoin:round]"
					>
						<tspan class={place.node === null ? 'fill-[var(--gray-11)]' : 'font-mono'}>
							{shorten(nodeLabel(place.node))}
						</tspan>
						<tspan class="fill-[var(--gray-11)]" dx="6">{formatNumber(place.value)}</tspan>
					</text>
				{/each}
			{/each}
		</svg>
	{/if}
</div>
