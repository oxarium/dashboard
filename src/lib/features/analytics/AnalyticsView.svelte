<script lang="ts">
	import { describeError } from '#lib/api/errors.js';
	import { queryClient } from '#lib/api/query-client.js';
	import AreaChart from '#lib/components/charts/AreaChart.svelte';
	import RankedBars from '#lib/components/charts/RankedBars.svelte';
	import CopyButton from '#lib/components/common/CopyButton.svelte';
	import EmptyState from '#lib/components/common/EmptyState.svelte';
	import QueryError from '#lib/components/common/QueryError.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Skeleton } from '#lib/components/ui/skeleton/index.js';
	import {
		change,
		compactMoney,
		compactNumber,
		formatNumber,
		inTimeZone,
		percentOf
	} from '#lib/i18n/format.js';
	import { m } from '#lib/paraglide/messages.js';
	import { cn } from '#lib/utils.js';
	import RadioIcon from '@lucide/svelte/icons/radio';
	import TrendingDownIcon from '@lucide/svelte/icons/trending-down';
	import TrendingUpIcon from '@lucide/svelte/icons/trending-up';
	import { createQuery, keepPreviousData } from '@tanstack/svelte-query';
	import { toast } from 'svelte-sonner';
	import {
		ANALYTICS_RANGES,
		analyticsKeys,
		analyticsQuery,
		updateAnalyticsSettings,
		type AnalyticsRange
	} from './api';

	/** Who came, what they did and what it earned, for one period. */
	let {
		projectId,
		environmentId,
		canManage = false
	}: { projectId: string; environmentId?: string | undefined; canManage?: boolean } = $props();

	let range = $state<AnalyticsRange>('7d');
	let metric = $state<'visitors' | 'pageviews'>('visitors');

	const analytics = createQuery(() => ({
		...analyticsQuery(projectId, range, environmentId),
		placeholderData: keepPreviousData
	}));

	const RANGE: Record<AnalyticsRange, () => string> = {
		'24h': m.analytics_range_24h,
		'7d': m.analytics_range_7d,
		'30d': m.analytics_range_30d,
		'90d': m.analytics_range_90d
	};
	const METRIC = { visitors: m.analytics_visitors, pageviews: m.analytics_pageviews };

	const points = $derived(
		(analytics.data?.series ?? []).map((bucket) => ({ at: bucket.at, value: bucket[metric] }))
	);
	// Hours for a day, days otherwise (the range the data was fetched for, not the one clicked).
	const hourly = $derived(analytics.data?.range === '24h');
	// Buckets start at the project's midnight and hours: label them in its time zone.
	const zone = $derived(analytics.data?.time_zone);
	const when = $derived(
		hourly
			? inTimeZone({ hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }, zone)
			: inTimeZone({ day: 'numeric', month: 'short' }, zone)
	);
	const whenLong = $derived(
		hourly
			? inTimeZone(
					{ day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' },
					zone
				)
			: inTimeZone({ dateStyle: 'medium' }, zone)
	);

	// `receiving` is project-wide and stays true once anything arrived; an environment or period
	// with nothing in it (a preview, the days after an erase) still gets the setup note.
	const quiet = $derived.by(() => {
		const data = analytics.data;
		if (!data) return false;
		const { totals } = data;
		return totals.visitors === 0 && totals.pageviews === 0 && data.events.length === 0;
	});
	const tiles = $derived.by(() => {
		const data = analytics.data;
		if (!data) return [];
		const { totals: now, previous: before, currency } = data;
		// Traffic figures only where something was counted; the rest (users, revenue) stays.
		const counted = data.receiving && !quiet;
		type Tile = { label: string; value: string; delta: string | null; up: boolean; wide?: boolean };
		// A figure the server does not have (the feature is off, or no visitors to divide by) is
		// left out instead of shown as zero.
		const tile = (
			label: string,
			current: number | null,
			earlier: number | null,
			show: (value: number) => string
		): Tile[] =>
			current === null
				? []
				: [
						{
							label,
							value: show(current),
							delta: earlier === null ? null : change(current, earlier),
							up: current >= (earlier ?? 0)
						}
					];
		const list: Tile[] = [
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
			...tile(m.analytics_new_users(), now.new_users, before.new_users, compactNumber),
			...tile(m.analytics_active_users(), now.active_users, before.active_users, compactNumber),
			...(currency
				? tile(m.analytics_revenue(), now.revenue, before.revenue, (value) =>
						compactMoney(value, currency)
					)
				: []),
			...(counted
				? [
						...tile(
							m.analytics_signup_rate(),
							now.signup_conversion,
							before.signup_conversion,
							percentOf
						),
						...tile(
							m.analytics_purchase_rate(),
							now.purchase_conversion,
							before.purchase_conversion,
							percentOf
						)
					]
				: [])
		];
		// An odd number of tiles leaves a hole in the grid: revenue, the one money figure, takes it.
		const revenue = list.find((item) => item.label === m.analytics_revenue());
		if (revenue && list.length > 3 && list.length % 2 === 1) revenue.wide = true;
		return list;
	});

	const cells = $derived(tiles.length + (tiles.some((item) => item.wide) ? 1 : 0));
	const columns = $derived(
		cells % 4 === 0 ? 'sm:grid-cols-4' : cells === 2 ? 'sm:grid-cols-2' : 'sm:grid-cols-3'
	);

	const share = (value: number) =>
		m.analytics_share({
			share: percentOf(value / Math.max(1, analytics.data?.totals.visitors ?? 1))
		});
	const tag = $derived(analytics.data?.script_tag ?? '');

	let turningOn = $state(false);
	async function turnOn() {
		turningOn = true;
		try {
			await updateAnalyticsSettings(projectId, { enabled: true });
			await queryClient.invalidateQueries({ queryKey: analyticsKeys.all(projectId) });
			toast.success(m.analytics_turned_on());
		} catch (error) {
			toast.error(describeError(error));
		} finally {
			turningOn = false;
		}
	}
</script>

<!-- One row of filters above everything they scope. -->
<fieldset class="mb-5" disabled={analytics.data?.enabled === false}>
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
{:else if !analytics.data.enabled}
	<EmptyState title={m.analytics_off_title()} note={m.analytics_off_note()} icon={RadioIcon}>
		{#snippet action()}
			{#if canManage}
				<Button disabled={turningOn} onclick={turnOn}>{m.analytics_turn_on()}</Button>
			{/if}
		{/snippet}
	</EmptyState>
{:else}
	{@const data = analytics.data}
	<!-- While another period loads, the previous one stays in place, dimmed. -->
	<div
		class={cn('grid gap-4 transition-opacity', analytics.isPlaceholderData && 'opacity-60')}
		aria-busy={analytics.isPlaceholderData}
	>
		{#if tiles.length > 0}
			<dl class={cn('grid grid-cols-2 gap-3', columns)}>
				{#each tiles as tile (tile.label)}
					<div
						class={cn(
							'flex min-w-0 flex-col-reverse gap-1 card px-4 py-3',
							tile.wide && 'col-span-2'
						)}
					>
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
		{/if}

		{#if !data.receiving || quiet}
			<section class="grid gap-3 hollow px-5 py-6" aria-labelledby="analytics-setup">
				<div class="flex items-center gap-3">
					<span
						class="flex size-10 shrink-0 items-center justify-center card rounded-xl text-gray-11"
						aria-hidden="true"
					>
						<RadioIcon class="size-5" />
					</span>
					<div class="grid gap-0.5">
						<h2 id="analytics-setup" class="font-medium">
							{data.receiving ? m.analytics_quiet_title() : m.analytics_setup_title()}
						</h2>
						<p class="text-sm text-gray-11">
							{data.receiving ? m.analytics_quiet_note() : m.analytics_setup_note()}
						</p>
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
					{when}
					{whenLong}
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

			<p class="-mt-1 text-[13px] text-gray-11">
				{m.analytics_days_in({
					zone: data.time_zone
				})}{#if data.estimated}{` · ${m.analytics_estimated()}`}{/if}
			</p>

			<div class="grid gap-4 md:grid-cols-2">
				{#each [{ id: 'pages', title: m.analytics_pages(), mono: true, rows: data.pages }, { id: 'referrers', title: m.analytics_referrers(), mono: false, rows: data.referrers }, { id: 'campaigns', title: m.analytics_campaigns(), mono: false, rows: data.campaigns }, { id: 'events', title: m.analytics_events(), mono: true, rows: data.events }].map( (list) => ({ ...list, rows: list.rows.map( (row) => ({ name: row.key, value: row.visitors }) ) }) ) as list (list.id)}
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
