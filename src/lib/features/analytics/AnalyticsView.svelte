<script lang="ts">
	import { toastFailure } from '#lib/components/common/failure-toast.js';
	import { queryClient } from '#lib/api/query-client.js';
	import AreaChart from '#lib/components/charts/AreaChart.svelte';
	import RankedBars from '#lib/components/charts/RankedBars.svelte';
	import CopyButton from '#lib/components/common/CopyButton.svelte';
	import EmptyState from '#lib/components/common/EmptyState.svelte';
	import QueryError from '#lib/components/common/QueryError.svelte';
	import { now as clockNow } from '#lib/components/common/now.svelte.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Skeleton } from '#lib/components/ui/skeleton/index.js';
	import {
		change,
		compactMoney,
		compactNumber,
		dateTime,
		formatNumber,
		inTimeZone,
		percentOf,
		relativeTime
	} from '#lib/i18n/format.js';
	import { m } from '#lib/paraglide/messages.js';
	import { cn } from '#lib/utils.js';
	import { createQuery, keepPreviousData } from '@tanstack/svelte-query';
	import { toast } from 'svelte-sonner';
	import {
		ANALYTICS_RANGES,
		analyticsKeys,
		analyticsQuery,
		updateAnalyticsSettings,
		type AnalyticsRange
	} from './api';
	import { agesBehind } from './numbers';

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
	/**
	 * The two rates divide a count of the last hours by visitors of whole days, and are no tracked
	 * funnel (insights.md AN-02): the mark says approximately.
	 */
	const roughly = (ratio: number) => `≈ ${percentOf(ratio)}`;
	const tiles = $derived.by(() => {
		const data = analytics.data;
		if (!data) return [];
		const { totals: now, previous: before, currency } = data;
		// Traffic figures only where something was counted; the rest (users, revenue) stays.
		const counted = data.receiving && !quiet;
		type Tile = { label: string; value: string; delta: string | null };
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
							delta: earlier === null ? null : change(current, earlier)
						}
					];
		const list: Tile[] = [
			...(counted
				? [
						{
							label: m.analytics_visitors(),
							value: compactNumber(now.visitors),
							delta: change(now.visitors, before.visitors)
						},
						{
							label: m.analytics_pageviews(),
							value: compactNumber(now.pageviews),
							delta: change(now.pageviews, before.pageviews)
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
							roughly
						),
						...tile(
							m.analytics_purchase_rate(),
							now.purchase_conversion,
							before.purchase_conversion,
							roughly
						)
					]
				: [])
		];
		return list;
	});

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
			toastFailure(error);
		} finally {
			turningOn = false;
		}
	}
</script>

<!-- One row of filters above everything they scope. -->
<fieldset class="mb-6" disabled={analytics.data?.enabled === false}>
	<legend class="sr-only">{m.analytics_range()}</legend>
	<div class="picks">
		{#each ANALYTICS_RANGES as option (option)}
			<label class="pick">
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
	<div class="grid gap-8" aria-busy="true">
		<Skeleton class="h-12 w-[32rem] max-w-full" />
		<Skeleton class="h-72" />
	</div>
{:else if analytics.isError}
	<QueryError error={analytics.error} retry={() => analytics.refetch()} />
{:else if !analytics.data.enabled}
	<EmptyState title={m.analytics_off_title()} note={m.analytics_off_note()}>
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
		class={cn('grid gap-8 transition-opacity', analytics.isPlaceholderData && 'opacity-60')}
		aria-busy={analytics.isPlaceholderData}
	>
		{#if tiles.length > 0}
			<dl class="flex flex-wrap gap-x-10 gap-y-5">
				{#each tiles as tile (tile.label)}
					<div class="flex flex-col-reverse gap-0.5">
						<dt class="text-[13px] whitespace-nowrap text-gray-11">{tile.label}</dt>
						<dd class="flex items-baseline gap-2 whitespace-nowrap">
							<span class="text-xl font-semibold">{tile.value}</span>
							{#if tile.delta}
								<span class="text-[13px] text-gray-11" data-tooltip={m.analytics_vs_previous()}>
									{tile.delta}
									<span class="sr-only">{m.analytics_vs_previous()}</span>
								</span>
							{/if}
						</dd>
					</div>
				{/each}
			</dl>
			{@const ages = agesBehind(data, clockNow.current)}
			{#if ages.length > 0}
				<!-- A count that is behind says its age; one that keeps up says nothing. -->
				<p
					class="-mt-5 flex flex-wrap gap-x-4 text-[13px] text-gray-11"
					data-testid="numbers-as-of"
				>
					{#each ages as age (age.of)}
						{@const time = relativeTime(age.at, clockNow.current)}
						<span data-tooltip={dateTime(age.at)}>
							{age.of === 'users'
								? m.analytics_users_as_of({ time })
								: m.analytics_revenue_as_of({ time })}
						</span>
					{/each}
				</p>
			{/if}
		{/if}

		{#if !data.receiving || quiet}
			<section class="grid max-w-2xl gap-2 text-sm" aria-labelledby="analytics-setup">
				<h2 id="analytics-setup" class="font-medium">
					{data.receiving ? m.analytics_quiet_title() : m.analytics_setup_title()}
				</h2>
				<p class="text-gray-11">
					{data.receiving ? m.analytics_quiet_note() : m.analytics_setup_note()}
				</p>
				<div class="flex items-center gap-1">
					<code class="min-w-0 overflow-x-auto font-mono text-[13px] whitespace-nowrap">
						{tag}
					</code>
					<CopyButton value={tag} variant="ghost" size="icon-sm" />
				</div>
			</section>
		{:else}
			<section aria-label={METRIC[metric]()}>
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
							<div class="picks">
								{#each ['visitors', 'pageviews'] as const as option (option)}
									<label class="pick">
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

			{#if data.estimated}
				<p class="-mt-4 text-[13px] text-gray-11">{m.analytics_estimated()}</p>
			{/if}

			<div class="grid gap-x-12 gap-y-8 md:grid-cols-2">
				{#each [{ id: 'pages', title: m.analytics_pages(), mono: true, rows: data.pages }, { id: 'referrers', title: m.analytics_referrers(), mono: false, rows: data.referrers }, { id: 'campaigns', title: m.analytics_campaigns(), mono: false, rows: data.campaigns }, { id: 'events', title: m.analytics_events(), mono: true, rows: data.events }].map( (list) => ({ ...list, rows: list.rows.map( (row) => ({ name: row.key, value: row.visitors }) ) }) ) as list (list.id)}
					<section aria-labelledby="analytics-{list.id}">
						<h2 id="analytics-{list.id}" class="mb-3 flex items-baseline text-sm font-medium">
							<span class="flex-1">{list.title}</span>
							<span class="text-[13px] font-normal text-gray-11">{m.analytics_visitors()}</span>
						</h2>
						{#if list.rows.length === 0}
							<p class="text-sm text-gray-11">{m.analytics_list_empty()}</p>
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
