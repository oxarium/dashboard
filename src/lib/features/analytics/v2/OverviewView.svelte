<script lang="ts">
	import AreaChart from '#lib/components/charts/AreaChart.svelte';
	import Card from '#lib/components/common/Card.svelte';
	import StatRow from '#lib/components/data/StatRow.svelte';
	import EmptyState from '#lib/components/common/EmptyState.svelte';
	import QueryError from '#lib/components/common/QueryError.svelte';
	import { Skeleton } from '#lib/components/ui/skeleton/index.js';
	import { useShell } from '#lib/features/shell/context.svelte.js';
	import { fullAnalytics } from '#lib/features/shell/nav.js';
	import { change, inTimeZone } from '#lib/i18n/format.js';
	import { m } from '#lib/paraglide/messages.js';
	import { cn } from '#lib/utils.js';
	import { createQuery, keepPreviousData } from '@tanstack/svelte-query';
	import { overviewQuery, rangeOf, type Overview, type Row } from './api';
	import CompareToggle from './CompareToggle.svelte';
	import DataNote from './DataNote.svelte';
	import { formatMetric, tickMetric } from './format';
	import { chartPoints } from './series';
	import { metricLabel } from './labels';
	import RangePicks from './RangePicks.svelte';
	import ScopeBar from './ScopeBar.svelte';
	import { scope } from './scope.svelte.js';
	import TopList from './TopList.svelte';

	/** Who came, how long they stayed and where from: the environment's totals and top lists. */
	let { environmentId }: { environmentId: string } = $props();

	// A server's own analytics (no oxa-analytics) answer the whole period only: no filters, and
	// nothing about countries and devices.
	const full = $derived(fullAnalytics(useShell()));

	// The row of figures: who came, what they saw, who left at once, how long the rest stayed.
	// Sessions and views per session are in Explore.
	const STATS = ['visitors', 'pageviews', 'bounce_rate', 'session_seconds'] as const;
	type Tile = (typeof STATS)[number];

	const overview = createQuery(() => ({
		...overviewQuery(environmentId, {
			range: rangeOf(scope.range),
			compare: scope.compare,
			...(full && scope.filters.length ? { filters: scope.filters } : {})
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
	// One chart, of who came or of what they saw; any other measure over time is in Explore.
	let charted = $state<'visitors' | 'pageviews'>('visitors');
	const chartedPoints = $derived(charted === 'visitors' ? visitors : pointsOf('pageviews'));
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

	const pick = (field: string) =>
		full ? (value: string) => scope.add({ field, op: 'eq', value }) : undefined;

	/** The lists, grouped: one card per question, a switch between its lists. */
	const GROUPS = [
		['pages', 'entry_pages'],
		['sources', 'campaigns'],
		['countries', 'devices', 'browsers', 'operating_systems'],
		['events']
	] as const;
	const GROUP_TITLE = [m.av2_pages_title, m.av2_sources, m.av2_audience, m.analytics_events];
	/** A list's name in its card's switch, where the card's title already says the rest. */
	const SHORT: Partial<Record<string, () => string>> = {
		pages: m.av2_switch_top,
		entry_pages: m.av2_switch_entry,
		sources: m.av2_referrers
	};
	let shown = $state<string[]>(GROUPS.map((group) => group[0]));
	const listOf = (id: string) => LISTS.find((list) => list.id === id)!;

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

{#if full}<ScopeBar compare ranges={false} />{/if}

{#if overview.isError}
	<QueryError error={overview.error} retry={() => overview.refetch()} />
{:else}
	{@const data = overview.data}
	<div
		class={cn('grid gap-6 transition-opacity', overview.isPlaceholderData && 'opacity-60')}
		aria-busy={overview.isPlaceholderData || overview.isPending}
	>
		<Card title={m.activity_title()} note={span} flush>
			{#snippet actions()}
				<!-- May shrink below its picks (they scroll), or a narrow screen is wider than it. -->
				<div class="flex max-w-full min-w-0 flex-wrap items-center gap-x-5 gap-y-2">
					{#if !full}<CompareToggle />{/if}
					<RangePicks segmented />
				</div>
			{/snippet}
			{#if !data}
				<div class="grid gap-4 p-5" aria-busy="true">
					<Skeleton class="h-20" />
					<Skeleton class="h-56" />
				</div>
			{:else}
				<StatRow {stats} testid="analytics-totals" />
				{#if quiet}
					<div class="border-t border-line px-5 py-2">
						<EmptyState
							title={m.av2_quiet_title()}
							note={full ? m.av2_quiet_note() : m.av2_quiet_note_plain()}
						/>
					</div>
				{:else}
					<section aria-label={perStep(charted)} class="border-t border-line p-5">
						<AreaChart
							kind="bars"
							points={chartedPoints}
							name={metricLabel(charted)}
							format={(value) => formatMetric(charted, value)}
							tick={(value) => tickMetric(charted, value)}
							{when}
							{whenLong}
							whenHeading={hourly ? m.chart_time() : m.chart_date()}
							integer
							height={180}
						>
							{#snippet header()}
								<fieldset>
									<legend class="sr-only">{m.analytics_metric()}</legend>
									<div class="picks">
										{#each ['visitors', 'pageviews'] as const as option (option)}
											<label class="pick">
												<input
													type="radio"
													name="av2-metric"
													value={option}
													checked={charted === option}
													class="sr-only"
													onchange={() => (charted = option)}
												/>
												{perStep(option)}
											</label>
										{/each}
									</div>
								</fieldset>
							{/snippet}
						</AreaChart>
					</section>
				{/if}
				<DataNote estimated={data.estimated} until={data.data_until} footer />
			{/if}
		</Card>

		{#if data && !quiet}
			{#snippet group(index: number)}
				{@const ids = GROUPS[index]!}
				{@const list = listOf(shown[index] ?? ids[0])}
				{@const rows = data![list.id] as Row[]}
				{#if ids.length > 1 || rows.length > 0}
					<TopList
						title={GROUP_TITLE[index]!()}
						{rows}
						dimension={list.dimension}
						metric={list.metric}
						mono={list.mono}
						onpick={pick(list.dimension)}
						testid="analytics-list-{list.id}"
					>
						{#snippet switcher()}
							{#if ids.length > 1}
								<div class="picks" role="group" aria-label={GROUP_TITLE[index]!()}>
									{#each ids as id (id)}
										<button
											type="button"
											class="pick"
											aria-pressed={list.id === id}
											onclick={() => (shown[index] = id)}
										>
											{(SHORT[id] ?? (() => listOf(id).title))()}
										</button>
									{/each}
								</div>
							{:else}
								<span class="text-[13px] text-gray-11">{metricLabel(list.metric)}</span>
							{/if}
						{/snippet}
					</TopList>
				{/if}
			{/snippet}
			<!-- Where people went leads; where they came from and who they are stand in the rail. -->
			<div class="grid items-start gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(19rem,1fr)]">
				<div class="grid min-w-0 gap-6">{@render group(0)}{@render group(3)}</div>
				<div class="grid min-w-0 gap-6">
					{@render group(1)}{#if full}{@render group(2)}{/if}
				</div>
			</div>
		{/if}
	</div>
{/if}
