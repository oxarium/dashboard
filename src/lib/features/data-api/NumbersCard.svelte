<script lang="ts">
	import AreaChart from '#lib/components/charts/AreaChart.svelte';
	import Card from '#lib/components/common/Card.svelte';
	import QueryError from '#lib/components/common/QueryError.svelte';
	import StatPicks from '#lib/components/data/StatPicks.svelte';
	import StatRow from '#lib/components/data/StatRow.svelte';
	import { Skeleton } from '#lib/components/ui/skeleton/index.js';
	import { METRICS_RANGES, timeLabels } from '#lib/features/databases/metrics.js';
	import { compactNumber, formatNumber } from '#lib/i18n/format.js';
	import { m } from '#lib/paraglide/messages.js';
	import { createQuery } from '@tanstack/svelte-query';
	import { dataApiMetricsQuery, type MetricsRange } from './api';
	import { barsOf, milliseconds, spanText, stepText } from './numbers';

	/**
	 * How much one environment's address is used and how it answers: four figures of the period, and
	 * a chart of the one that is chosen.
	 */
	let { projectId, environmentId }: { projectId: string; environmentId: string } = $props();

	const RANGE_LABEL: Record<MetricsRange, () => string> = {
		'1h': m.db_graph_range_1h,
		'24h': m.analytics_range_24h,
		'7d': m.analytics_range_7d,
		'30d': m.analytics_range_30d
	};
	let range = $state<MetricsRange>('24h');
	let chosen = $state<'requests' | 'errors_4xx' | 'errors_5xx' | 'latency_p95_ms'>('requests');
	const numbers = createQuery(() => ({
		...dataApiMetricsQuery(projectId, environmentId, range),
		placeholderData: (previous) => previous
	}));

	// A count over a million has no room beside the others on a phone.
	const count = (value: number) => (value < 1e6 ? formatNumber(value) : compactNumber(value));
	const view = $derived.by(() => {
		const data = numbers.data;
		if (!data) return undefined;
		const { totals } = data;
		const stats = [
			{ id: 'requests', label: m.data_api_requests(), value: count(totals.requests) },
			{ id: 'errors_4xx', label: m.data_api_errors_4xx(), value: count(totals.errors_4xx) },
			{ id: 'errors_5xx', label: m.data_api_errors_5xx(), value: count(totals.errors_5xx) },
			{
				id: 'latency_p95_ms',
				label: m.data_api_p95(),
				value: totals.latency_p95_ms === null ? '—' : milliseconds(totals.latency_p95_ms)
			}
		] as const;
		const time = chosen === 'latency_p95_ms';
		const chart = time
			? {
					points: data.at.map((at, i) => ({ at, value: data[chosen][i] ?? null })),
					step_s: data.step_s
				}
			: barsOf(data, data[chosen]);
		const several = data.range === '7d' || data.range === '30d';
		return {
			stats: [...stats],
			none: totals.requests === 0,
			name: stats.find((stat) => stat.id === chosen)!.label,
			points: chart.points,
			step: stepText(chart.step_s),
			kind: time ? ('area' as const) : ('bars' as const),
			format: time ? milliseconds : formatNumber,
			tick: time ? milliseconds : compactNumber,
			when: timeLabels(data.range).when,
			whenLong: spanText(chart.step_s, several)
		};
	});
</script>

<Card title={m.data_api_traffic()} flush>
	{#snippet actions()}
		<fieldset class="max-w-full min-w-0">
			<legend class="sr-only">{m.analytics_range()}</legend>
			<div class="picks segmented">
				{#each METRICS_RANGES as option (option)}
					<label class="pick">
						<input
							type="radio"
							name="data-api-range"
							value={option}
							checked={range === option}
							class="sr-only"
							onchange={() => (range = option)}
						/>
						{RANGE_LABEL[option]()}
					</label>
				{/each}
			</div>
		</fieldset>
	{/snippet}
	{#if numbers.isError && !view}
		<div class="p-5"><QueryError error={numbers.error} retry={() => numbers.refetch()} /></div>
	{:else if !view}
		<div aria-busy="true">
			<StatRow stats={[]} loading={4} />
			<div class="border-t border-line p-5"><Skeleton class="h-52" /></div>
		</div>
	{:else if view.none}
		<p class="row py-3 text-sm text-gray-11">{m.data_api_no_requests()}</p>
	{:else}
		<div class={['transition-opacity', numbers.isPlaceholderData && 'opacity-60']}>
			<StatPicks
				stats={view.stats}
				legend={m.analytics_metric()}
				bind:chosen
				testid="data-api-numbers"
			/>
			<div class="border-t border-line p-5" data-testid="data-api-chart">
				<AreaChart
					kind={view.kind}
					points={view.points}
					name={view.name}
					format={view.format}
					tick={view.tick}
					when={view.when}
					whenLong={view.whenLong}
					whenHeading={m.chart_time()}
					gap={m.data_api_no_requests()}
					integer={view.kind === 'bars'}
					height={180}
				>
					{#snippet header()}
						<p class="text-[13px] text-gray-11">{m.data_api_per_step({ step: view.step })}</p>
					{/snippet}
				</AreaChart>
			</div>
		</div>
	{/if}
</Card>
