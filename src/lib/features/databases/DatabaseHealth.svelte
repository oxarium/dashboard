<script lang="ts">
	import Card from '#lib/components/common/Card.svelte';
	import type { Database, MetricsRange } from '#lib/api/types.js';
	import AreaChart from '#lib/components/charts/AreaChart.svelte';
	import QueryError from '#lib/components/common/QueryError.svelte';
	import RowsSkeleton from '#lib/components/common/RowsSkeleton.svelte';
	import { dataApiMetricsQuery, dataApiQuery } from '#lib/features/data-api/api.js';
	import { apiGraphs } from '#lib/features/data-api/metrics.js';
	import { bytes } from '#lib/features/fleet/units.js';
	import { compactNumber, formatNumber } from '#lib/i18n/format.js';
	import { m } from '#lib/paraglide/messages.js';
	import { cn } from '#lib/utils.js';
	import CircleAlertIcon from '@lucide/svelte/icons/circle-alert';
	import CircleCheckIcon from '@lucide/svelte/icons/circle-check';
	import MoonIcon from '@lucide/svelte/icons/moon';
	import TriangleAlertIcon from '@lucide/svelte/icons/triangle-alert';
	import { createQuery } from '@tanstack/svelte-query';
	import type { Component } from 'svelte';
	import { metricsQuery } from './api';
	import { Button } from '#lib/components/ui/button/index.js';
	import { useShell } from '#lib/features/shell/context.svelte.js';
	import { to } from '#lib/routes.js';
	import { page } from '$app/state';
	import ChangesTimeline from './ChangesTimeline.svelte';
	import {
		annotationMarkers,
		healthNotes,
		METRICS_RANGES,
		perMinute,
		pointsOf,
		stateBands,
		timeLabels,
		type HealthGraph,
		type HealthNote
	} from './metrics';

	/**
	 * How a database is doing (OB-01): a sentence or two first, then small graphs over one time
	 * axis (one crosshair moves them all), each against its limit where it has one, with asleep
	 * and down stretches shaded and what changed marked; the same changes listed below. A project's
	 * Data API answers from this database, so its graphs follow while it is on.
	 */
	let {
		db,
		sizeHref
	}: {
		db: Pick<Database, 'id' | 'kind' | 'project_id' | 'environment_id'>;
		/** A self-hosted server: where its operator gives the database more memory. */
		sizeHref?: string;
	} = $props();
	const shell = useShell();

	const RANGE_LABEL: Record<MetricsRange, () => string> = {
		'1h': m.db_graph_range_1h,
		'24h': m.analytics_range_24h,
		'7d': m.analytics_range_7d,
		'30d': m.analytics_range_30d
	};
	const NOTE: Record<HealthNote['tone'], { icon: Component; class: string }> = {
		ok: { icon: CircleCheckIcon, class: 'text-success-text' },
		muted: { icon: MoonIcon, class: 'text-gray-11' },
		warning: { icon: TriangleAlertIcon, class: 'text-warning-text' },
		danger: { icon: CircleAlertIcon, class: 'text-danger-text' }
	};

	let range = $state<MetricsRange>('24h');
	let active = $state<number>();
	const metrics = createQuery(() => ({ ...metricsQuery(db.id, range), placeholderData: (p) => p }));
	const api = createQuery(() => ({
		...dataApiQuery(db.project_id ?? ''),
		enabled: db.kind === 'project' && Boolean(db.project_id)
	}));
	const calls = createQuery(() => ({
		...dataApiMetricsQuery(db.project_id ?? '', db.environment_id ?? '', range),
		enabled: api.data?.enabled === true && Boolean(db.environment_id),
		placeholderData: (p) => p
	}));

	const view = $derived.by(() => {
		const data = metrics.data;
		if (!data) return undefined;
		const { limits, at } = data;
		const percent = (value: number) => `${formatNumber(Math.round(value))}%`;
		const wakes = data.wake_p95_ms.some((v) => v !== null);
		const charts: HealthGraph[] = [
			{
				key: 'cpu',
				name: m.db_graph_cpu(),
				hint: m.db_graph_cpu_hint({ cpu: formatNumber(limits.cpu_millis / 1000) }),
				points: pointsOf(at, data.cpu_millis, (v) => (100 * v) / limits.cpu_millis),
				format: percent,
				ceiling: { value: 100, label: m.db_graph_limit() }
			},
			{
				key: 'memory',
				name: m.db_graph_memory(),
				hint: m.db_graph_memory_hint({ limit: bytes(limits.memory_bytes) }),
				points: pointsOf(at, data.memory_bytes),
				format: (v) => bytes(v),
				binary: true,
				ceiling: { value: limits.memory_bytes, label: m.db_graph_limit() }
			},
			{
				key: 'connections',
				name: m.db_graph_connections(),
				hint: m.db_graph_connections_hint(),
				points: pointsOf(at, data.connections),
				format: formatNumber,
				tick: compactNumber,
				integer: true
			},
			{
				key: 'transactions',
				name: m.db_graph_transactions(),
				hint: m.db_graph_transactions_hint(),
				points: pointsOf(at, data.transactions, perMinute(data)),
				format: (v) => formatNumber(Math.round(v * 10) / 10),
				tick: compactNumber
			}
		];
		if (wakes)
			charts.push({
				key: 'wake',
				name: m.db_graph_wake(),
				hint: m.db_graph_wake_hint(),
				points: pointsOf(at, data.wake_p95_ms),
				format: (v) => `${formatNumber(Math.round(v / 100) / 10)} s`
			});
		charts.push({
			key: 'storage',
			name: m.db_graph_storage(),
			hint: m.db_graph_storage_hint({ quota: bytes(limits.quota_bytes) }),
			points: pointsOf(at, data.size_bytes),
			format: (v) => bytes(v),
			binary: true,
			ceiling: { value: limits.quota_bytes, label: m.db_graph_quota() }
		});
		if (api.data?.enabled && calls.data) charts.push(...apiGraphs(calls.data));
		return {
			data,
			notes: healthNotes(data),
			bands: stateBands(data),
			markers: annotationMarkers(data),
			...timeLabels(data.range),
			charts
		};
	});
</script>

<!-- What needs doing comes first, as its own card: a limit came close or was hit. In the cloud a
     bigger size is one step away (the workspace plan); on a self-hosted server its operator sizes
     it in the database's settings. -->
{#if view && view.notes.some((note) => note.tone === 'warning' || note.tone === 'danger')}
	{@const urgent = view.notes.some((note) => note.tone === 'danger')}
	<section
		data-card
		data-testid="db-attention"
		aria-labelledby="db-attention-{db.id}"
		class={cn(
			'mb-6 grid gap-3 rounded-lg border px-5 py-4 shadow-(--elev-sm) sm:flex sm:items-start sm:justify-between sm:gap-6',
			urgent ? 'border-danger/40 bg-danger-subtle' : 'border-warning-line bg-warning-subtle'
		)}
	>
		<div class="grid min-w-0 gap-1.5">
			<h2 id="db-attention-{db.id}" class="text-[15px] font-semibold">{m.db_attention()}</h2>
			<ul class="grid gap-1">
				{#each view.notes.filter((note) => note.tone === 'warning' || note.tone === 'danger') as note (note.text)}
					{@const Icon = NOTE[note.tone].icon}
					<li class="flex items-start gap-2 text-sm">
						<Icon class={cn('mt-0.5 size-4 shrink-0', NOTE[note.tone].class)} aria-hidden="true" />
						<span>{note.text}</span>
					</li>
				{/each}
			</ul>
		</div>
		{#if shell.cloud && page.params.ws}
			<Button href={to.workspacePlan(page.params.ws)} variant="outline" size="sm" class="shrink-0">
				{m.db_upgrade_size()}
			</Button>
		{:else if !shell.cloud && sizeHref}
			<Button href={sizeHref} variant="outline" size="sm" class="shrink-0">
				{m.db_upgrade_size()}
			</Button>
		{/if}
	</section>
{/if}

<!-- How it has done: the range sits in the title row, the notes, charts and changes below. -->
<div data-testid="db-health">
	<Card title={m.db_health()}>
		{#snippet actions()}
			<fieldset>
				<legend class="sr-only">{m.analytics_range()}</legend>
				<div class="picks">
					{#each METRICS_RANGES as option (option)}
						<label class="pick">
							<input
								type="radio"
								name="db-health-range-{db.id}"
								value={option}
								checked={range === option}
								class="sr-only"
								onchange={() => {
									range = option;
									active = undefined;
								}}
							/>
							{RANGE_LABEL[option]()}
						</label>
					{/each}
				</div>
			</fieldset>
		{/snippet}
		<div class="grid gap-4">
			{#if metrics.isPending}
				<RowsSkeleton rows={4} columns={2} />
			{:else if metrics.isError}
				<QueryError error={metrics.error} retry={() => metrics.refetch()} />
			{:else if view}
				<ul class="grid gap-1.5" data-testid="db-health-notes">
					{#each view.notes.filter((note) => note.tone !== 'warning' && note.tone !== 'danger') as note (note.text)}
						{@const Icon = NOTE[note.tone].icon}
						<li class="flex items-start gap-2 text-sm">
							<Icon
								class={cn('mt-0.5 size-4 shrink-0', NOTE[note.tone].class)}
								aria-hidden="true"
							/>
							<span>{note.text}</span>
						</li>
					{/each}
				</ul>

				<div
					class="grid gap-3 md:grid-cols-2"
					class:opacity-60={metrics.isPlaceholderData || calls.isPlaceholderData}
				>
					{#each view.charts as chart (chart.key)}
						<div data-testid="db-graph-{chart.key}">
							<AreaChart
								points={chart.points}
								name={chart.name}
								format={chart.format}
								tick={chart.tick ?? chart.format}
								integer={chart.integer ?? false}
								binary={chart.binary ?? false}
								when={view.when}
								whenLong={view.whenLong}
								whenHeading={m.chart_time()}
								height={150}
								bands={view.bands}
								markers={view.markers}
								ceiling={chart.ceiling}
								bind:active
							>
								{#snippet header()}
									<h3 class="text-[13px] font-medium">{chart.name}</h3>
									<p class="text-xs text-gray-11">{chart.hint}</p>
								{/snippet}
							</AreaChart>
						</div>
					{/each}
				</div>

				{#if calls.isError}
					<QueryError error={calls.error} retry={() => calls.refetch()} />
				{/if}

				{#key range}
					<ChangesTimeline annotations={view.data.annotations ?? []} />
				{/key}
			{/if}
		</div>
	</Card>
</div>
