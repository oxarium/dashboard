<script lang="ts">
	import Card from '#lib/components/common/Card.svelte';
	import AreaChart from '#lib/components/charts/AreaChart.svelte';
	import QueryError from '#lib/components/common/QueryError.svelte';
	import { Skeleton } from '#lib/components/ui/skeleton/index.js';
	import { useShell } from '#lib/features/shell/context.svelte.js';
	import { fullAnalytics } from '#lib/features/shell/nav.js';
	import { compactNumber, formatNumber, timeOfDay } from '#lib/i18n/format.js';
	import { m } from '#lib/paraglide/messages.js';
	import { createQuery } from '@tanstack/svelte-query';
	import { realtimeQuery, type Row } from './api';
	import { bucketsUntil, dense } from './series';
	import DataNote from './DataNote.svelte';
	import TopList from './TopList.svelte';

	/** Who is here now: the last 5 and 30 minutes, asked again every 15 seconds. */
	let { environmentId }: { environmentId: string } = $props();

	// A server's own analytics (no oxa-analytics) do not know countries.
	const full = $derived(fullAnalytics(useShell()));
	const live = createQuery(() => realtimeQuery(environmentId));

	// Per-minute buckets are UTC minutes; shown in the browser's time.
	const points = $derived(
		live.data
			? dense<Row>(
					live.data.per_minute,
					bucketsUntil(Date.now(), 30, 'minute', 'UTC'),
					(bucket) => ({
						bucket,
						pageviews: 0
					})
				).map((row) => ({ at: `${String(row.bucket)}Z`, value: Number(row.pageviews ?? 0) }))
			: []
	);
</script>

{#if live.isPending}
	<div class="grid gap-8" aria-busy="true">
		<Skeleton class="h-16 w-72" />
		<Skeleton class="h-56" />
	</div>
{:else if live.isError}
	<QueryError error={live.error} retry={() => live.refetch()} />
{:else}
	{@const data = live.data}
	<div class="grid gap-6">
		<Card title={m.activity_title()} flush>
			<dl class="flex flex-wrap items-end gap-x-12 gap-y-5 p-5" data-testid="analytics-realtime">
				<div class="flex flex-col-reverse gap-0.5">
					<dt class="flex items-center gap-2 text-[13px] text-gray-11">
						<span class="relative flex size-2" aria-hidden="true">
							<span
								class="absolute inline-flex size-full animate-ping rounded-full bg-success-solid/60 motion-reduce:hidden"
							></span>
							<span class="relative inline-flex size-2 rounded-full bg-success-solid"></span>
						</span>
						{m.av2_now_5m()}
					</dt>
					<dd class="text-4xl font-semibold tabular-nums">{formatNumber(data.visitors_5m)}</dd>
				</div>
				<div class="flex flex-col-reverse gap-0.5">
					<dt class="text-[13px] text-gray-11">{m.av2_now_30m()}</dt>
					<dd class="text-xl font-semibold tabular-nums">{formatNumber(data.visitors_30m)}</dd>
				</div>
			</dl>

			<section aria-label={m.av2_per_minute()} class="border-t border-line p-5">
				<AreaChart
					{points}
					name={m.analytics_pageviews()}
					format={formatNumber}
					tick={compactNumber}
					when={timeOfDay}
					whenHeading={m.chart_time()}
					integer
					height={180}
				>
					{#snippet header()}
						<h2 class="text-sm font-medium">{m.av2_per_minute()}</h2>
					{/snippet}
				</AreaChart>
			</section>
			<DataNote estimated={data.estimated} until={data.data_until} footer />
		</Card>

		<div class="grid gap-6 md:grid-cols-2">
			<TopList
				title={m.analytics_pages()}
				rows={data.pages}
				dimension="path"
				metric="visitors"
				mono
			/>
			<TopList
				title={m.av2_sources()}
				rows={data.sources}
				dimension="referrer_source"
				metric="visitors"
			/>
			{#if full}
				<TopList
					title={m.av2_countries()}
					rows={data.countries}
					dimension="country"
					metric="visitors"
				/>
			{/if}
			<TopList
				title={m.analytics_events()}
				rows={data.events}
				dimension="goal"
				metric="events"
				mono
			/>
		</div>
	</div>
{/if}
