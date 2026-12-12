<script lang="ts">
	import { Button } from '#lib/components/ui/button/index.js';
	import { m } from '#lib/paraglide/messages.js';
	import ChartAreaIcon from '@lucide/svelte/icons/chart-area';
	import TableIcon from '@lucide/svelte/icons/table-2';
	import type { Snippet } from 'svelte';
	import { labelIndexes, niceScale } from './scale';

	export type ChartPoint = { at: string; value: number };

	/**
	 * One measure over time: a 2 px line over a light wash, a crosshair that snaps to the nearest
	 * point (pointer or arrow keys), and the same numbers as a table. One series, so no legend:
	 * `name` says what is plotted.
	 */
	let {
		points,
		name,
		format,
		tick = format,
		when,
		whenLong = when,
		whenHeading = m.chart_date(),
		integer = false,
		height = 220,
		header
	}: {
		points: ChartPoint[];
		/** What the values are ("Revenue"). Names the chart, the tooltip row and the table column. */
		name: string;
		/** A value in full (tooltip, table). */
		format: (value: number) => string;
		/** A value on the axis (compact). */
		tick?: (value: number) => string;
		/** A point's time under the axis. */
		when: (at: string) => string;
		/** A point's time in the tooltip and the table. */
		whenLong?: (at: string) => string;
		whenHeading?: string;
		/** Values are counts: no fractional ticks. */
		integer?: boolean;
		height?: number;
		/** Title area, left of the chart/table switch. */
		header?: Snippet;
	} = $props();

	const RIGHT = 10;
	const TOP = 10;
	const BOTTOM = 24;

	let width = $state(0);
	let active = $state<number>();
	let asTable = $state(false);

	const scale = $derived(niceScale(Math.max(0, ...points.map((p) => p.value)), { integer }));
	// Room for the widest axis label (11 px digits are about 6.4 px wide), so none is cut off.
	const LEFT = $derived(
		Math.ceil(Math.max(...scale.ticks.map((value) => tick(value).length), 2) * 6.4) + 14
	);
	const plotWidth = $derived(Math.max(0, width - LEFT - RIGHT));
	const plotHeight = $derived(height - TOP - BOTTOM);
	const x = (index: number) =>
		LEFT + (points.length > 1 ? (index / (points.length - 1)) * plotWidth : plotWidth / 2);
	const y = (value: number) => TOP + (1 - value / scale.max) * plotHeight;

	const line = $derived(
		points
			.map((p, i) => `${i === 0 ? 'M' : 'L'}${x(i).toFixed(1)},${y(p.value).toFixed(1)}`)
			.join('')
	);
	const area = $derived(
		points.length > 1
			? `${line}L${x(points.length - 1).toFixed(1)},${TOP + plotHeight}L${x(0).toFixed(1)},${TOP + plotHeight}Z`
			: ''
	);
	// One label per ~72 px, so dates never touch.
	const labels = $derived(labelIndexes(points.length, plotWidth / 72));
	const current = $derived(active === undefined ? undefined : points[active]);
	// What a screen reader hears: the point under the crosshair, the latest one before any move.
	const spoken = $derived.by(() => {
		const point = current ?? points.at(-1);
		return point ? `${whenLong(point.at)}: ${format(point.value)}` : '';
	});

	function nearest(event: PointerEvent) {
		const box = (event.currentTarget as SVGElement).getBoundingClientRect();
		const ratio = plotWidth > 0 ? (event.clientX - box.left - LEFT) / plotWidth : 0;
		active = Math.max(0, Math.min(points.length - 1, Math.round(ratio * (points.length - 1))));
	}
	function onkeydown(event: KeyboardEvent) {
		const last = points.length - 1;
		const from = active ?? last;
		let next: number | undefined;
		if (event.key === 'ArrowLeft') next = Math.max(0, active === undefined ? last : from - 1);
		else if (event.key === 'ArrowRight')
			next = Math.min(last, active === undefined ? last : from + 1);
		else if (event.key === 'Home') next = 0;
		else if (event.key === 'End') next = last;
		else if (event.key === 'Escape') active = undefined;
		if (next === undefined) return;
		event.preventDefault();
		active = next;
	}
</script>

<div class="grid gap-3">
	<div class="flex items-start gap-3">
		<div class="min-w-0 flex-1">{@render header?.()}</div>
		<Button
			variant="ghost"
			size="sm"
			class="-mt-1 -mr-2 text-gray-11"
			aria-pressed={asTable}
			onclick={() => (asTable = !asTable)}
		>
			{#if asTable}
				<ChartAreaIcon aria-hidden="true" />{m.chart_show_chart()}
			{:else}
				<TableIcon aria-hidden="true" />{m.chart_show_table()}
			{/if}
		</Button>
	</div>

	{#if asTable}
		<div class="overflow-auto rounded-lg well" style:max-height="{height}px">
			<table class="w-full text-[13px]">
				<thead class="sticky top-0 bg-gray-2 text-left text-gray-11">
					<tr>
						<th scope="col" class="px-3 py-1.5 font-medium">{whenHeading}</th>
						<th scope="col" class="px-3 py-1.5 text-right font-medium">{name}</th>
					</tr>
				</thead>
				<tbody class="divide-y divide-line">
					{#each points as point (point.at)}
						<tr>
							<td class="px-3 py-1.5">{whenLong(point.at)}</td>
							<td class="px-3 py-1.5 text-right tabular-nums">{format(point.value)}</td>
						</tr>
					{/each}
				</tbody>
			</table>
		</div>
	{:else}
		<!-- A slider over the points: arrow keys move the crosshair, and the point is read out. -->
		<div
			class="relative rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-ring"
			bind:clientWidth={width}
			role="slider"
			aria-label={name}
			aria-orientation="horizontal"
			aria-valuemin={0}
			aria-valuemax={Math.max(0, points.length - 1)}
			aria-valuenow={active ?? Math.max(0, points.length - 1)}
			aria-valuetext={spoken}
			tabindex="0"
			{onkeydown}
			onblur={() => (active = undefined)}
		>
			<svg
				{width}
				{height}
				viewBox="0 0 {width} {height}"
				class="block touch-pan-y select-none"
				aria-hidden="true"
				onpointermove={nearest}
				onpointerdown={nearest}
				onpointerleave={() => (active = undefined)}
			>
				{#if width > 0}
					{#each scale.ticks as value (value)}
						<line
							x1={LEFT}
							x2={width - RIGHT}
							y1={y(value)}
							y2={y(value)}
							stroke="var(--line)"
							stroke-width="1"
							shape-rendering="crispEdges"
						/>
						<text
							x={LEFT - 8}
							y={y(value)}
							dy="0.32em"
							text-anchor="end"
							class="fill-gray-11 text-[11px] tabular-nums"
						>
							{tick(value)}
						</text>
					{/each}
					{#each labels as index (index)}
						<text
							x={x(index)}
							y={height - 6}
							text-anchor={index === 0 ? 'start' : index === points.length - 1 ? 'end' : 'middle'}
							class="fill-gray-11 text-[11px] tabular-nums"
						>
							{when(points[index]?.at ?? '')}
						</text>
					{/each}
					{#if area}
						<path d={area} fill="var(--chart-1)" opacity="0.1" />
					{/if}
					<path
						d={line}
						fill="none"
						stroke="var(--chart-1)"
						stroke-width="2"
						stroke-linejoin="round"
						stroke-linecap="round"
					/>
					{#if current && active !== undefined}
						<line
							x1={x(active)}
							x2={x(active)}
							y1={TOP}
							y2={TOP + plotHeight}
							stroke="var(--line-strong)"
							stroke-width="1"
							shape-rendering="crispEdges"
						/>
						<circle
							cx={x(active)}
							cy={y(current.value)}
							r="4.5"
							fill="var(--chart-1)"
							stroke="var(--card)"
							stroke-width="2"
						/>
					{:else if points.length === 1 && points[0]}
						<circle cx={x(0)} cy={y(points[0].value)} r="4.5" fill="var(--chart-1)" />
					{/if}
				{/if}
			</svg>
			{#if current && active !== undefined}
				<div
					class="pointer-events-none absolute z-10 grid -translate-x-1/2 gap-0.5 rounded-lg overlay px-2.5 py-1.5 text-center whitespace-nowrap"
					style:left="{Math.max(64, Math.min(width - 64, x(active)))}px"
					style:top="{Math.max(0, y(current.value) - 58)}px"
				>
					<span class="text-[13px] font-semibold tabular-nums">{format(current.value)}</span>
					<span class="text-[11px] text-gray-11">{whenLong(current.at)}</span>
				</div>
			{/if}
		</div>
	{/if}
</div>
