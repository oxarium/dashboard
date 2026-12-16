<script lang="ts">
	import AreaChart from '#lib/components/charts/AreaChart.svelte';
	import Card from '#lib/components/common/Card.svelte';
	import StatRow from '#lib/components/data/StatRow.svelte';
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
	import RangePicks from './RangePicks.svelte';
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
	// The row of figures: who came, what they saw, who left at once, how long the rest stayed. The
	// other two are a pick away on the second chart.
	const STATS = ['visitors', 'pageviews', 'bounce_rate', 'session_seconds'] as const;
	// Visitors always stand as bars; the second chart shows the figure picked beside it.
	let metric = $state<Exclude<Tile, 'visitors'>>('pageviews');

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
	const pointsOf = (of: Tile) =>
		chartPoints(overview.data?.series, of, {
			range: scope.range,
			interval: hourly ? 'hour' : 'day',
			timeZone: scope.timeZone
		});
	const visitors = $derived(pointsOf('visitors'));
	const points = $derived(pointsOf(metric));
	const perStep = (of: Tile) =>
		(hourly ? m.av2_per_hour : m.av2_per_day)({ metric: metricLabel(of) });
	// The period in dates, and what it is compared with.
	const span = $derived(
		visitors.length
			? [
					`${whenLong(visitors[0]!.at)} – ${whenLong(visitors.at(-1)!.at)}`,
					scope.compare === 'none' ? '' : m.analytics_vs_previous()
				]
					.filter(Boolean)
					.join(' · ')
			: undefined
	);
	const stats = $derived(
		overview.data
			? STATS.map((tile) => {
					const now = overview.data!.totals[tile];
					const before = overview.data!.compare?.totals[tile];
					const moved =
						before === undefined || now === null ? null : change(Number(now), Number(before));
					return {
						label: metricLabel(tile),
						value: formatMetric(tile, now),
						// The card's line already says what it is compared with; a true minus sign.
						sub: moved?.replace(/^-/, '−')
					};
				})
			: []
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

<ScopeBar compare ranges={false} />

{#if overview.isError}
	<QueryError error={overview.error} retry={() => overview.refetch()} />
{:else}
	{@const data = overview.data}
	<div
		class={cn('grid gap-6 transition-opacity', overview.isPlaceholderData && 'opacity-60')}
		aria-busy={overview.isPlaceholderData || overview.isPending}
	>
		<Card title={m.activity_title()} note={span} flush>
			{#snippet actions()}<RangePicks segmented />{/snippet}
			{#if !data}
				<div class="grid gap-4 p-5" aria-busy="true">
					<Skeleton class="h-20" />
					<Skeleton class="h-56" />
				</div>
			{:else}
				<StatRow {stats} testid="analytics-totals" />
				{#if quiet}
					<div class="border-t border-line">
						<EmptyState title={m.av2_quiet_title()} note={m.av2_quiet_note()} />
					</div>
				{:else}
					<div class="grid gap-px border-t border-line bg-line lg:grid-cols-2">
						<section aria-label={perStep('visitors')} class="bg-sheet p-5">
							<AreaChart
								kind="bars"
								points={visitors}
								name={metricLabel('visitors')}
								format={(value) => formatMetric('visitors', value)}
								tick={(value) => tickMetric('visitors', value)}
								{when}
								{whenLong}
								whenHeading={hourly ? m.chart_time() : m.chart_date()}
								integer
							>
								{#snippet header()}
									<h3 class="text-sm text-gray-11">{perStep('visitors')}</h3>
								{/snippet}
							</AreaChart>
						</section>
						<section aria-label={perStep(metric)} class="bg-sheet p-5">
							<AreaChart
								kind={isCount(metric) ? 'bars' : 'line'}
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
									<label class="inline-flex items-center gap-1 text-sm text-gray-11">
										<span class="sr-only">{m.analytics_metric()}</span>
										<select
											bind:value={metric}
											class="-ml-1 h-7 rounded-md bg-transparent px-1 text-sm text-gray-11 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
											data-testid="analytics-metric"
										>
											{#each TILES.filter((tile) => tile !== 'visitors') as option (option)}
												<option value={option}>{perStep(option)}</option>
											{/each}
										</select>
									</label>
								{/snippet}
							</AreaChart>
						</section>
					</div>
				{/if}
			{/if}
		</Card>

		{#if data && !quiet}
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
		{#if data}
			<DataNote estimated={data.estimated} until={data.data_until} />
		{/if}
	</div>
{/if}
