<script lang="ts">
	import AreaChart from '#lib/components/charts/AreaChart.svelte';
	import EmptyState from '#lib/components/common/EmptyState.svelte';
	import QueryError from '#lib/components/common/QueryError.svelte';
	import { Skeleton } from '#lib/components/ui/skeleton/index.js';
	import { change, inTimeZone } from '#lib/i18n/format.js';
	import { m } from '#lib/paraglide/messages.js';
	import { cn } from '#lib/utils.js';
	import { createQuery, keepPreviousData } from '@tanstack/svelte-query';
	import { overviewQuery, rangeOf, type Overview, type Row } from './api';
	import DataNote from './DataNote.svelte';
	import { formatMetric, isCount, tickMetric } from './format';
	import { chartPoints } from './series';
	import { metricLabel } from './labels';
	import ScopeBar from './ScopeBar.svelte';
	import { scope } from './scope.svelte.js';
	import TopList from './TopList.svelte';

	/** Who came, how long they stayed and where from: the environment's totals and top lists. */
	let { environmentId }: { environmentId: string } = $props();

	const TILES = [
		'visitors',
		'sessions',
		'pageviews',
		'views_per_session',
		'bounce_rate',
		'session_seconds'
	] as const;
	type Tile = (typeof TILES)[number];
	let metric = $state<Tile>('visitors');

	const overview = createQuery(() => ({
		...overviewQuery(environmentId, {
			range: rangeOf(scope.range),
			compare: scope.compare,
			...(scope.filters.length ? { filters: scope.filters } : {})
		}),
		placeholderData: keepPreviousData
	}));

	const hourly = $derived(scope.range === '24h');
	// Buckets are wall times of the project's time zone: shown as they are.
	const when = $derived(
		hourly
			? inTimeZone({ hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }, 'UTC')
			: inTimeZone({ day: 'numeric', month: 'short' }, 'UTC')
	);
	const whenLong = $derived(
		hourly
			? inTimeZone(
					{ day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' },
					'UTC'
				)
			: inTimeZone({ dateStyle: 'medium' }, 'UTC')
	);
	const points = $derived(
		chartPoints(overview.data?.series, metric, {
			range: scope.range,
			interval: hourly ? 'hour' : 'day',
			timeZone: scope.timeZone
		})
	);
	const quiet = $derived(
		!!overview.data &&
			Number(overview.data.totals.visitors ?? 0) === 0 &&
			overview.data.events.length === 0
	);

	const pick = (field: string) => (value: string) => scope.add({ field, op: 'eq', value });

	type List = {
		id: keyof Overview & string;
		title: string;
		dimension: string;
		metric: string;
		mono?: boolean;
	};
	const LISTS: List[] = $derived([
		{ id: 'pages', title: m.analytics_pages(), dimension: 'path', metric: 'visitors', mono: true },
		{
			id: 'entry_pages',
			title: m.av2_entry_pages(),
			dimension: 'entry_page',
			metric: 'sessions',
			mono: true
		},
		{ id: 'sources', title: m.av2_sources(), dimension: 'referrer_source', metric: 'visitors' },
		{
			id: 'campaigns',
			title: m.analytics_campaigns(),
			dimension: 'utm_campaign',
			metric: 'visitors'
		},
		{ id: 'countries', title: m.av2_countries(), dimension: 'country', metric: 'visitors' },
		{ id: 'devices', title: m.av2_devices(), dimension: 'device', metric: 'visitors' },
		{ id: 'browsers', title: m.av2_browsers(), dimension: 'browser', metric: 'visitors' },
		{ id: 'operating_systems', title: m.av2_systems(), dimension: 'os', metric: 'visitors' },
		{ id: 'events', title: m.analytics_events(), dimension: 'goal', metric: 'events', mono: true }
	]);
</script>

<ScopeBar compare />

{#if overview.isPending}
	<div class="grid gap-8" aria-busy="true">
		<Skeleton class="h-12 w-[32rem] max-w-full" />
		<Skeleton class="h-72" />
	</div>
{:else if overview.isError}
	<QueryError error={overview.error} retry={() => overview.refetch()} />
{:else}
	{@const data = overview.data}
	<div
		class={cn('grid gap-8 transition-opacity', overview.isPlaceholderData && 'opacity-60')}
		aria-busy={overview.isPlaceholderData}
	>
		<dl class="flex flex-wrap gap-x-10 gap-y-5" data-testid="analytics-totals">
			{#each TILES as tile (tile)}
				{@const now = data.totals[tile]}
				{@const before = data.compare?.totals[tile]}
				{@const moved =
					before === undefined || now === null ? null : change(Number(now), Number(before))}
				<div class="flex flex-col-reverse gap-0.5">
					<dt class="text-[13px] whitespace-nowrap text-gray-11">{metricLabel(tile)}</dt>
					<dd class="flex items-baseline gap-2 whitespace-nowrap">
						<span class="text-xl font-semibold tabular-nums">{formatMetric(tile, now)}</span>
						{#if moved}
							<span class="text-[13px] text-gray-11" data-tooltip={m.analytics_vs_previous()}>
								{moved}
								<span class="sr-only">{m.analytics_vs_previous()}</span>
							</span>
						{/if}
					</dd>
				</div>
			{/each}
		</dl>

		{#if quiet}
			<EmptyState title={m.av2_quiet_title()} note={m.av2_quiet_note()} />
		{:else}
			<section aria-label={metricLabel(metric)}>
				<AreaChart
					{points}
					name={metricLabel(metric)}
					format={(value) => formatMetric(metric, value)}
					tick={(value) => tickMetric(metric, value)}
					{when}
					{whenLong}
					whenHeading={hourly ? m.chart_time() : m.chart_date()}
					integer={isCount(metric)}
				>
					{#snippet header()}
						<fieldset>
							<legend class="sr-only">{m.analytics_metric()}</legend>
							<div class="picks">
								{#each TILES as option (option)}
									<label class="pick">
										<input
											type="radio"
											name="analytics-v2-metric"
											value={option}
											checked={metric === option}
											class="sr-only"
											onchange={() => (metric = option)}
										/>
										{metricLabel(option)}
									</label>
								{/each}
							</div>
						</fieldset>
					{/snippet}
				</AreaChart>
			</section>

			<div class="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
				{#each LISTS as list (list.id)}
					<TopList
						title={list.title}
						rows={data[list.id] as Row[]}
						dimension={list.dimension}
						metric={list.metric}
						mono={list.mono}
						onpick={pick(list.dimension)}
						testid="analytics-list-{list.id}"
					/>
				{/each}
			</div>
		{/if}
		<DataNote estimated={data.estimated} until={data.data_until} />
	</div>
{/if}
