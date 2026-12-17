<script lang="ts">
	import AreaChart from '#lib/components/charts/AreaChart.svelte';
	import Card from '#lib/components/common/Card.svelte';
	import { Skeleton } from '#lib/components/ui/skeleton/index.js';
	import { analyticsQuery } from '#lib/features/analytics/api.js';
	import { compactNumber, formatNumber, shortDate } from '#lib/i18n/format.js';
	import { m } from '#lib/paraglide/messages.js';
	import type { ResolvedPathname } from '$app/types';
	import { createQuery } from '@tanstack/svelte-query';

	/**
	 * Who came in the last 7 days: visitors and page views as figures, visitors per day as bars.
	 * Drawn only where the project's script reports; a project without one shows nothing here.
	 */
	let {
		projectId,
		environmentId,
		analytics
	}: {
		projectId: string;
		environmentId: string;
		/** The Analytics page, beside the title. */
		analytics: ResolvedPathname;
	} = $props();

	const query = createQuery(() => analyticsQuery(projectId, '7d', environmentId));
	const data = $derived(query.data);
	const points = $derived(
		(data?.series ?? []).map((bucket) => ({ at: bucket.at, value: bucket.visitors }))
	);
	const weekday = (iso: string) =>
		new Intl.DateTimeFormat(undefined, { weekday: 'short' }).format(new Date(iso));
	const change = (now: number, before: number) =>
		before > 0 ? Math.round(((now - before) / before) * 100) : null;
</script>

{#snippet figure(label: string, value: number, before: number)}
	{@const delta = change(value, before)}
	<div class="min-w-0">
		<p class="text-[13px] text-gray-11">{label}</p>
		<p class="mt-0.5 flex items-baseline gap-2">
			<span class="font-display text-[1.75rem] leading-tight tabular-nums">
				{formatNumber(value)}
			</span>
			{#if delta !== null && delta !== 0}
				<span
					class={['text-[13px] tabular-nums', delta > 0 ? 'text-success-text' : 'text-gray-11']}
				>
					{delta > 0 ? '+' : ''}{delta}%
				</span>
			{/if}
		</p>
	</div>
{/snippet}

{#if query.isPending}
	<Card title={m.today_traffic()} note={m.today_last_7d()}>
		<Skeleton class="h-40 w-full" />
	</Card>
{:else if data?.enabled && data.receiving}
	<Card title={m.today_traffic()} note={m.today_last_7d()} flush>
		{#snippet actions()}
			<a
				href={analytics}
				class="rounded-sm text-[13px] text-gray-11 underline-offset-4 outline-none hover:text-foreground hover:underline focus-visible:ring-2 focus-visible:ring-ring"
			>
				{m.nav_analytics()}
			</a>
		{/snippet}
		<div class="px-5 pt-4 pb-2" data-testid="today-traffic">
			<AreaChart
				kind="bars"
				{points}
				name={m.analytics_visitors()}
				format={formatNumber}
				tick={compactNumber}
				when={weekday}
				whenLong={shortDate}
				integer
				height={160}
			>
				{#snippet header()}
					<div class="flex flex-wrap gap-x-10 gap-y-2">
						{@render figure(m.analytics_visitors(), data.totals.visitors, data.previous.visitors)}
						{@render figure(
							m.analytics_pageviews(),
							data.totals.pageviews,
							data.previous.pageviews
						)}
					</div>
				{/snippet}
			</AreaChart>
		</div>
	</Card>
{/if}
