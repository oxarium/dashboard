<script lang="ts">
	import { Button } from '#lib/components/ui/button/index.js';
	import { m } from '#lib/paraglide/messages.js';
	import ChartAreaIcon from '@lucide/svelte/icons/chart-area';
	import TableIcon from '@lucide/svelte/icons/table-2';
	import type { Snippet } from 'svelte';
	import { pointNotes, type PointNote } from './notes';
	import { labelIndexes, niceScale } from './scale';
	import type { ChartBand, ChartMarker, ChartPoint } from './types';

	/**
	 * One measure over time: a 2 px line over a light wash, a crosshair that snaps to the nearest
	 * point (pointer or arrow keys), and the same numbers as a table. One series, so no legend:
	 * `name` says what is plotted. Optional: gaps, shaded bands, event markers and a dashed
	 * ceiling; `active` binds the crosshair so several charts of one time axis move together.
	 * `kind`: `bars` for counts (a terracotta bar per point), `line` for money and rates (a thin
	 * line in ink, no wash), `area` for the rest.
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
		header,
		bands = [],
		markers = [],
		ceiling,
		binary = false,
		gap = m.chart_no_data(),
		kind = 'area',
		active = $bindable()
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
		bands?: ChartBand[];
		markers?: ChartMarker[];
		/** A limit the values run against, drawn dashed and always inside the scale. */
		ceiling?: { value: number; label: string };
		/** Byte values: ticks on 1, 2, 4 … KiB/MiB/GiB steps. */
		binary?: boolean;
		/** Said where a point has no value and no band explains why. */
		gap?: string;
		kind?: 'area' | 'bars' | 'line';
		/** Index of the point under the crosshair. */
		active?: number;
	} = $props();

	const RIGHT = 10;
	const TOP = 10;
	const BOTTOM = 24;

	let width = $state(0);
	let tipWidth = $state(0);
	let asTable = $state(false);

	const values = $derived(points.map((p) => p.value).filter((v): v is number => v !== null));
	const scale = $derived(
		niceScale(Math.max(0, ...values, ceiling?.value ?? 0), { integer, binary })
	);
	// Room for the widest axis label (11 px digits are about 6.4 px wide), so none is cut off.
	const LEFT = $derived(
		Math.ceil(Math.max(...scale.ticks.map((value) => tick(value).length), 2) * 6.4) + 14
	);
	const plotWidth = $derived(Math.max(0, width - LEFT - RIGHT));
	const plotHeight = $derived(height - TOP - BOTTOM);
	const bottom = $derived(TOP + plotHeight);
	// Bars stand in the middle of their own slot; a line runs from the first point to the last.
	const slot = $derived(points.length ? plotWidth / points.length : plotWidth);
	const x = (index: number) =>
		kind === 'bars'
			? LEFT + (index + 0.5) * slot
			: LEFT + (points.length > 1 ? (index / (points.length - 1)) * plotWidth : plotWidth / 2);
	const barWidth = $derived(Math.max(2, Math.min(18, slot * 0.6)));
	const y = (value: number) => TOP + (1 - value / scale.max) * plotHeight;

	// Points are evenly spaced: a time maps to a fractional index between them.
	const start = $derived(points.length ? Date.parse(points[0]!.at) : 0);
	const step = $derived(points.length > 1 ? Date.parse(points[1]!.at) - start : 60_000);
	const indexAt = (iso: string) =>
		Math.max(0, Math.min(points.length - 1, (Date.parse(iso) - start) / step));

	/** Runs of measured points; a `null` ends one. */
	const runs = $derived.by(() => {
		const out: number[][] = [];
		let run: number[] = [];
		points.forEach((p, i) => {
			if (p.value === null) {
				if (run.length) out.push(run);
				run = [];
			} else run.push(i);
		});
		if (run.length) out.push(run);
		return out;
	});
	const line = $derived(
		runs
			.map((run) =>
				run
					.map(
						(i, k) => `${k === 0 ? 'M' : 'L'}${x(i).toFixed(1)},${y(points[i]!.value!).toFixed(1)}`
					)
					.join('')
			)
			.join('')
	);
	const area = $derived(
		runs
			.filter((run) => run.length > 1)
			.map((run) => {
				const top = run
					.map(
						(i, k) => `${k === 0 ? 'M' : 'L'}${x(i).toFixed(1)},${y(points[i]!.value!).toFixed(1)}`
					)
					.join('');
				return `${top}L${x(run.at(-1)!).toFixed(1)},${bottom}L${x(run[0]!).toFixed(1)},${bottom}Z`;
			})
			.join('')
	);
	/** Lone measured points (no neighbour to draw a line to) get a dot. */
	const lone = $derived(runs.filter((run) => run.length === 1).map((run) => run[0]!));

	const shaded = $derived(
		bands.map((band) => {
			const from = x(indexAt(band.from));
			const to = band.to === null ? x(points.length - 1) : x(indexAt(band.to));
			return { ...band, x: from, width: Math.max(1, to - from) };
		})
	);
	const marks = $derived(markers.map((marker) => ({ ...marker, x: x(indexAt(marker.at)) })));

	// One label per ~72 px, so dates never touch.
	const labels = $derived(labelIndexes(points.length, plotWidth / 72));
	const current = $derived(active === undefined ? undefined : points[active]);
	// How far the middle of the tooltip stays from both edges.
	const tipEdge = $derived(Math.max(64, tipWidth / 2));

	/** What explains the point at `index`: the bands over it and the markers inside its step. */
	function notes(index: number): PointNote[] {
		const point = points[index];
		return point ? pointNotes(Date.parse(point.at), step, bands, markers) : [];
	}
	const valueText = (point: ChartPoint, index: number) =>
		point.value === null ? (notes(index)[0]?.text ?? gap) : format(point.value);

	// What a screen reader hears: the point under the crosshair, the latest one before any move.
	const spoken = $derived.by(() => {
		const index = active ?? points.length - 1;
		const point = points[index];
		if (!point) return '';
		const extra = notes(index)
			.map((n) => n.text)
			.join(', ');
		return `${whenLong(point.at)}: ${valueText(point, index)}${extra ? ` (${extra})` : ''}`;
	});

	function nearest(event: PointerEvent) {
		const box = (event.currentTarget as SVGElement).getBoundingClientRect();
		const ratio = plotWidth > 0 ? (event.clientX - box.left - LEFT) / plotWidth : 0;
		const index =
			kind === 'bars' ? Math.floor(ratio * points.length) : Math.round(ratio * (points.length - 1));
		active = Math.max(0, Math.min(points.length - 1, index));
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
		<div class="overflow-auto" style:max-height="{height}px">
			<table class="w-full text-[13px]" data-chart-table>
				<thead class="sticky top-0 bg-background text-left text-gray-11">
					<tr>
						<th scope="col" class="py-1.5 pr-3 font-medium">{whenHeading}</th>
						<th scope="col" class="py-1.5 pl-3 text-right font-medium">{name}</th>
					</tr>
				</thead>
				<tbody class="divide-y divide-line">
					{#each points as point, index (index)}
						{@const extra = notes(index)}
						<tr>
							<td class="py-1.5 pr-3">
								{whenLong(point.at)}
								{#each extra as note, n (n)}
									<span class="block text-xs" class:text-danger-text={note.danger}>
										{note.text}
									</span>
								{/each}
							</td>
							<td class="py-1.5 pl-3 text-right align-top tabular-nums">
								{point.value === null ? '—' : format(point.value)}
							</td>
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
					{#each shaded as band, index (index)}
						<rect
							x={band.x}
							y={TOP}
							width={band.width}
							height={plotHeight}
							fill={band.tone === 'danger' ? 'var(--danger-subtle)' : 'var(--gray-3)'}
						/>
					{/each}
					{#each scale.ticks as value (value)}
						<line
							x1={LEFT}
							x2={width - RIGHT}
							y1={y(value)}
							y2={y(value)}
							stroke="var(--line)"
							stroke-width="1"
							stroke-dasharray={value === 0 ? undefined : '3 4'}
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
						{@const text = when(points[index]?.at ?? '')}
						<!-- Under its bar, but the last of many narrow ones never past the edge. -->
						<text
							x={kind === 'bars' ? Math.min(x(index), width - text.length * 3.2) : x(index)}
							y={height - 6}
							text-anchor={kind === 'bars'
								? 'middle'
								: index === 0
									? 'start'
									: index === points.length - 1
										? 'end'
										: 'middle'}
							class="fill-gray-11 text-[11px] tabular-nums"
						>
							{text}
						</text>
					{/each}
					{#if ceiling}
						<line
							x1={LEFT}
							x2={width - RIGHT}
							y1={y(ceiling.value)}
							y2={y(ceiling.value)}
							stroke="var(--gray-11)"
							stroke-width="1"
							stroke-dasharray="4 3"
							shape-rendering="crispEdges"
						/>
						<text
							x={width - RIGHT}
							y={y(ceiling.value) < TOP + 12 ? y(ceiling.value) + 12 : y(ceiling.value) - 4}
							text-anchor="end"
							class="fill-gray-11 text-[11px]"
						>
							{ceiling.label}
						</text>
					{/if}
					{#if kind === 'bars'}
						{#each points as point, index (index)}
							{#if point.value !== null && point.value > 0}
								{@const top = y(point.value)}
								<rect
									x={x(index) - barWidth / 2}
									y={top}
									width={barWidth}
									height={Math.max(1, bottom - top)}
									rx={Math.min(3, barWidth / 2)}
									fill="var(--accent-9)"
									opacity={active === undefined || active === index ? 1 : 0.55}
								/>
							{/if}
						{/each}
					{:else}
						{#if area && kind === 'area'}
							<path d={area} fill="var(--chart-1)" opacity="0.1" />
						{/if}
						<path
							d={line}
							fill="none"
							stroke={kind === 'line' ? 'var(--gray-10)' : 'var(--chart-1)'}
							stroke-width={kind === 'line' ? 1.5 : 2}
							stroke-linejoin="round"
							stroke-linecap="round"
						/>
						{#each lone as index (index)}
							<circle
								cx={x(index)}
								cy={y(points[index]!.value!)}
								r="3"
								fill={kind === 'line' ? 'var(--gray-10)' : 'var(--chart-1)'}
							/>
						{/each}
					{/if}
					{#each marks as mark, index (index)}
						<line
							x1={mark.x}
							x2={mark.x}
							y1={TOP}
							y2={bottom}
							stroke={mark.tone === 'danger' ? 'var(--danger-text)' : 'var(--gray-10)'}
							stroke-width="1"
							stroke-dasharray="2 2"
						/>
						<circle
							cx={mark.x}
							cy={TOP}
							r="3.5"
							fill={mark.tone === 'danger' ? 'var(--danger-text)' : 'var(--gray-10)'}
							stroke="var(--card)"
							stroke-width="2"
						/>
					{/each}
					{#if current && active !== undefined}
						<line
							x1={x(active)}
							x2={x(active)}
							y1={TOP}
							y2={bottom}
							stroke="var(--line-strong)"
							stroke-width="1"
							shape-rendering="crispEdges"
						/>
						{#if current.value !== null && kind !== 'bars'}
							<circle
								cx={x(active)}
								cy={y(current.value)}
								r="4.5"
								fill={kind === 'line' ? 'var(--gray-11)' : 'var(--chart-1)'}
								stroke="var(--card)"
								stroke-width="2"
							/>
						{/if}
					{/if}
				{/if}
			</svg>
			{#if current && active !== undefined}
				{@const extra = notes(active)}
				<div
					class="pointer-events-none absolute z-10 grid w-max max-w-64 -translate-x-1/2 gap-0.5 rounded-lg overlay px-2.5 py-1.5 text-center"
					bind:clientWidth={tipWidth}
					style:left="{Math.max(tipEdge, Math.min(width - tipEdge, x(active)))}px"
					style:top="{Math.max(
						0,
						(current.value === null ? TOP + plotHeight / 2 : y(current.value)) -
							58 -
							extra.length * 16
					)}px"
				>
					<span class="text-[13px] font-semibold whitespace-nowrap tabular-nums">
						{valueText(current, active)}
					</span>
					<span class="text-[11px] whitespace-nowrap text-gray-11">{whenLong(current.at)}</span>
					{#each extra as note, n (n)}
						<span class="text-[11px]" class:text-danger-text={note.danger}>{note.text}</span>
					{/each}
				</div>
			{/if}
		</div>
	{/if}
</div>
