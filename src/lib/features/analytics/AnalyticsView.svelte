<script lang="ts">
	import AreaChart from '#lib/components/charts/AreaChart.svelte';
	import RankedBars from '#lib/components/charts/RankedBars.svelte';
	import CopyButton from '#lib/components/common/CopyButton.svelte';
	import QueryError from '#lib/components/common/QueryError.svelte';
	import { Skeleton } from '#lib/components/ui/skeleton/index.js';
	import {
		change,
		clock,
		compactMoney,
		compactNumber,
		dateTime,
		dayMonth,
		formatNumber,
		percentOf,
		shortDate
	} from '#lib/i18n/format.js';
	import { m } from '#lib/paraglide/messages.js';
	import { cn } from '#lib/utils.js';
	import RadioIcon from '@lucide/svelte/icons/radio';
	import TrendingDownIcon from '@lucide/svelte/icons/trending-down';
	import TrendingUpIcon from '@lucide/svelte/icons/trending-up';
	import { createQuery, keepPreviousData } from '@tanstack/svelte-query';
	import { ANALYTICS_RANGES, analyticsQuery, type AnalyticsRange } from './api';

	/** Who came, what they did and what it earned, for one period. */
	let { projectId }: { projectId: string } = $props();

	let range = $state<AnalyticsRange>('7d');
	let metric = $state<'visitors' | 'pageviews'>('visitors');

	const analytics = createQuery(() => ({
		...analyticsQuery(projectId, range),
		placeholderData: keepPreviousData
	}));

	const RANGE: Record<AnalyticsRange, () => string> = {
		'24h': m.analytics_range_24h,
		'7d': m.analytics_range_7d,
		'30d': m.analytics_range_30d
	};
	const METRIC = { visitors: m.analytics_visitors, pageviews: m.analytics_pageviews };

	const points = $derived(
		(analytics.data?.series ?? []).map((bucket) => ({ at: bucket.at, value: bucket[metric] }))
	);
	// Hours for a day, days otherwise (the range the data was fetched for, not the one clicked).
	const hourly = $derived(analytics.data?.range === '24h');

	const tiles = $derived.by(() => {
		const data = analytics.data;
		if (!data) return [];
		const { totals: now, previous: before, currency } = data;
		const counted = data.receiving;
		return [
			...(counted
				? [
						{
							label: m.analytics_visitors(),
							value: compactNumber(now.visitors),
							delta: change(now.visitors, before.visitors),
							up: now.visitors >= before.visitors
						},
						{
							label: m.analytics_pageviews(),
							value: compactNumber(now.pageviews),
							delta: change(now.pageviews, before.pageviews),
							up: now.pageviews >= before.pageviews
						}
					]
				: []),
			{
				label: m.analytics_new_users(),
				value: compactNumber(now.new_users),
				delta: change(now.new_users, before.new_users),
				up: now.new_users >= before.new_users
			},
			{
				label: m.analytics_active_users(),
				value: compactNumber(now.active_users),
				delta: change(now.active_users, before.active_users),
				up: now.active_users >= before.active_users
			},
			{
				label: m.analytics_revenue(),
				value: compactMoney(now.revenue, currency),
				delta: change(now.revenue, before.revenue),
				up: now.revenue >= before.revenue
			},
			...(counted
				? [
						{
							label: m.analytics_conversion(),
							value: percentOf(now.conversion),
							delta: change(now.conversion, before.conversion),
							up: now.conversion >= before.conversion
						}
					]
				: [])
		];
	});

	const share = (value: number) =>
		m.analytics_share({
			share: percentOf(value / Math.max(1, analytics.data?.totals.visitors ?? 1))
		});
	// Written in two parts: the closing tag in one piece would end this script block.
	const CLOSE = '</' + 'script>';
	const tag = $derived(
		analytics.data
			? `<script defer src="${analytics.data.script_url}" data-project="${projectId}">${CLOSE}`
			: ''
	);
</script>

<!-- One row of filters above everything they scope. -->
<fieldset class="mb-5">
	<legend class="sr-only">{m.analytics_range()}</legend>
	<div class="inline-flex gap-0.5 rounded-[11px] well p-[3px]">
		{#each ANALYTICS_RANGES as option (option)}
			<label
				class={cn(
					'inline-flex h-7 cursor-pointer items-center rounded-lg border border-transparent px-3 text-[13px] text-gray-11 transition-colors hover:text-foreground has-focus-visible:ring-2 has-focus-visible:ring-ring',
					range === option &&
						'border-line bg-card font-medium text-foreground shadow-[var(--elev-xs),var(--edge)]'
				)}
			>
				<input
					type="radio"
					name="analytics-range"
					value={option}
					checked={range === option}
					class="sr-only"
					onchange={() => (range = option)}
				/>
				{RANGE[option]()}
			</label>
		{/each}
	</div>
</fieldset>

{#if analytics.isPending}
	<div class="grid gap-4" aria-busy="true">
		<Skeleton class="h-20 rounded-xl" />
		<Skeleton class="h-72 rounded-xl" />
	</div>
{:else if analytics.isError}
	<QueryError error={analytics.error} retry={() => analytics.refetch()} />
{:else}
	{@const data = analytics.data}
	<!-- While another period loads, the previous one stays in place, dimmed. -->
	<div
		class={cn('grid gap-4 transition-opacity', analytics.isPlaceholderData && 'opacity-60')}
		aria-busy={analytics.isPlaceholderData}
	>
		<dl
			class={cn(
				'grid grid-cols-2 gap-3',
				tiles.length > 3 ? 'sm:grid-cols-3 xl:grid-cols-6' : 'sm:grid-cols-3'
			)}
		>
			{#each tiles as tile (tile.label)}
				<div class="flex min-w-0 flex-col-reverse gap-1 card px-4 py-3">
					<dt class="truncate text-[13px] text-gray-11">{tile.label}</dt>
					<dd class="grid gap-0.5">
						<span class="truncate text-2xl font-semibold tracking-tight">{tile.value}</span>
						<span
							class={cn(
								'flex h-4 items-center gap-1 text-xs font-medium',
								tile.up ? 'text-success-text' : 'text-danger-text'
							)}
							data-tooltip={tile.delta ? m.analytics_vs_previous() : undefined}
						>
							{#if tile.delta}
								{#if tile.up}
									<TrendingUpIcon class="size-3.5" aria-hidden="true" />
								{:else}
									<TrendingDownIcon class="size-3.5" aria-hidden="true" />
								{/if}
								{tile.delta}
								<span class="sr-only">{m.analytics_vs_previous()}</span>
							{/if}
						</span>
					</dd>
				</div>
			{/each}
		</dl>

		{#if !data.receiving}
			<section class="grid gap-3 hollow px-5 py-6" aria-labelledby="analytics-setup">
				<div class="flex items-center gap-3">
					<span
						class="flex size-10 shrink-0 items-center justify-center card rounded-xl text-gray-11"
						aria-hidden="true"
					>
						<RadioIcon class="size-5" />
					</span>
					<div class="grid gap-0.5">
						<h2 id="analytics-setup" class="font-medium">{m.analytics_setup_title()}</h2>
						<p class="text-sm text-gray-11">{m.analytics_setup_note()}</p>
					</div>
				</div>
				<div class="flex items-center gap-2 card rounded-lg py-1.5 pr-1.5 pl-3">
					<code class="min-w-0 flex-1 overflow-x-auto font-mono text-[12.5px] whitespace-nowrap">
						{tag}
					</code>
					<CopyButton value={tag} variant="ghost" size="icon-sm" />
				</div>
			</section>
		{:else}
			<section class="card p-5" aria-label={METRIC[metric]()}>
				<AreaChart
					{points}
					name={METRIC[metric]()}
					format={formatNumber}
					tick={compactNumber}
					when={hourly ? clock : dayMonth}
					whenLong={hourly ? dateTime : shortDate}
					whenHeading={hourly ? m.chart_time() : m.chart_date()}
					integer
				>
					{#snippet header()}
						<fieldset>
							<legend class="sr-only">{m.analytics_metric()}</legend>
							<div class="flex gap-4">
								{#each ['visitors', 'pageviews'] as const as option (option)}
									<label
										class={cn(
											'cursor-pointer rounded border-b-2 pb-1 text-sm transition-colors has-focus-visible:ring-2 has-focus-visible:ring-ring',
											metric === option
												? 'border-[var(--chart-1)] font-medium text-foreground'
												: 'border-transparent text-gray-11 hover:text-foreground'
										)}
									>
										<input
											type="radio"
											name="analytics-metric"
											value={option}
											checked={metric === option}
											class="sr-only"
											onchange={() => (metric = option)}
										/>
										{METRIC[option]()}
									</label>
								{/each}
							</div>
						</fieldset>
					{/snippet}
				</AreaChart>
			</section>

			<div class="grid gap-4 lg:grid-cols-3">
				{#each [{ id: 'pages', title: m.analytics_pages(), mono: true, rows: data.pages.map( (p) => ({ name: p.path, value: p.visitors }) ) }, { id: 'referrers', title: m.analytics_referrers(), mono: false, rows: data.referrers.map( (r) => ({ name: r.source, value: r.visitors }) ) }, { id: 'campaigns', title: m.analytics_campaigns(), mono: false, rows: data.campaigns.map( (c) => ({ name: c.name, value: c.visitors }) ) }] as list (list.id)}
					<section class="card p-4" aria-labelledby="analytics-{list.id}">
						<h2 id="analytics-{list.id}" class="mb-3 flex items-baseline text-sm font-semibold">
							<span class="flex-1">{list.title}</span>
							<span class="text-xs font-normal text-gray-11">{m.analytics_visitors()}</span>
						</h2>
						{#if list.rows.length === 0}
							<p class="py-4 text-center text-sm text-gray-11">{m.analytics_list_empty()}</p>
						{:else}
							<RankedBars
								rows={list.rows.toSorted((a, b) => b.value - a.value)}
								format={formatNumber}
								detail={(row) => share(row.value)}
								mono={list.mono}
							/>
						{/if}
					</section>
				{/each}
			</div>
		{/if}
	</div>
{/if}
