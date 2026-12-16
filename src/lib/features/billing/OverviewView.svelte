<script lang="ts">
	import BillingError from './BillingError.svelte';
	import type { ResolvedPathname } from '$app/types';
	import AreaChart from '#lib/components/charts/AreaChart.svelte';
	import EmptyState from '#lib/components/common/EmptyState.svelte';
	import StatStrip from '#lib/components/common/StatStrip.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Skeleton } from '#lib/components/ui/skeleton/index.js';
	import { useShell } from '#lib/features/shell/context.svelte.js';
	import {
		change,
		compactMoney,
		dayMonth,
		formatNumber,
		money,
		shortDate
	} from '#lib/i18n/format.js';
	import { m } from '#lib/paraglide/messages.js';
	import { createQuery } from '@tanstack/svelte-query';
	import { billingSummaryQuery } from './api';
	import ConnectionLine from './ConnectionLine.svelte';
	import { lastDays } from './labels';

	/** Money coming in: the last 30 days, what needs attention, where it goes. */
	let {
		projectId,
		environmentId,
		connectionHref,
		onreview
	}: {
		projectId: string;
		environmentId: string;
		connectionHref: ResolvedPathname;
		/** Opens the payments waiting for a decision. */
		onreview: () => void;
	} = $props();

	const shell = useShell();
	const admin = $derived(shell.can('admin'));
	const summary = createQuery(() => billingSummaryQuery(projectId, environmentId));

	const points = $derived.by(() => {
		const daily = summary.data?.daily ?? [];
		const days = lastDays(daily.length);
		return daily.map((value, i) => ({ at: days[i] ?? '', value }));
	});
	const delta = $derived(
		summary.data ? change(summary.data.revenue.last_30d, summary.data.revenue.previous_30d) : null
	);
</script>

{#if summary.isPending}
	<div class="grid gap-4" aria-busy="true">
		<Skeleton class="h-80" />
		<Skeleton class="h-8 w-96 max-w-full" />
	</div>
{:else if summary.isError}
	<BillingError error={summary.error} retry={() => summary.refetch()} />
{:else}
	{@const data = summary.data}
	{@const empty = data.revenue.last_30d === 0 && data.payments.paid_30d === 0}
	{#if data.connections.length === 0 && empty}
		<EmptyState title={m.billing_no_connection()} note={m.billing_no_connection_note()}>
			{#snippet action()}
				{#if admin}
					<Button href={connectionHref}>{m.billing_connect()}</Button>
				{/if}
			{/snippet}
		</EmptyState>
	{:else}
		<div class="grid gap-7">
			{#if data.awaiting_review > 0}
				<div class="relative flex flex-wrap items-center gap-x-4 gap-y-1 text-sm" role="status">
					<span class="hang dot text-amber" aria-hidden="true"></span>
					<p class="min-w-0">
						{m.billing_review_banner({ count: formatNumber(data.awaiting_review) })}
					</p>
					<Button size="sm" variant="outline" onclick={onreview}>
						{m.billing_review_open()}
					</Button>
				</div>
			{/if}

			<section aria-labelledby="revenue-heading">
				<!-- Money as a thin grey line; counts elsewhere are terracotta bars. -->
				<AreaChart
					kind="line"
					{points}
					name={m.billing_paid_per_day()}
					format={(value) => money(value, data.currency)}
					tick={(value) => compactMoney(value, data.currency)}
					when={dayMonth}
					whenLong={shortDate}
				>
					{#snippet header()}
						<h2 id="revenue-heading" class="text-[13px] font-medium text-gray-11">
							{m.billing_revenue_30d()}
						</h2>
						<p class="mt-1 font-display text-stat wrap-anywhere tabular-nums">
							{money(data.revenue.last_30d, data.currency)}
						</p>
						{#if delta}
							<p class="mt-1.5 flex flex-wrap items-center gap-x-1.5 text-[13px] text-gray-11">
								<span class="font-medium text-foreground">{delta}</span>
								{m.billing_vs_previous()}
							</p>
						{/if}
					{/snippet}
				</AreaChart>
			</section>

			<StatStrip
				stats={[
					{ label: m.billing_stat_today(), value: money(data.revenue.today, data.currency) },
					{ label: m.billing_stat_paid(), value: formatNumber(data.payments.paid_30d) },
					{ label: m.billing_stat_failed(), value: formatNumber(data.payments.failed_30d) },
					{
						label: m.billing_stat_subscriptions(),
						value: formatNumber(data.active_subscriptions)
					}
				]}
			/>

			{#if data.connections.length > 0}
				<a
					href={connectionHref}
					class="rows rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
				>
					{#each data.connections as connection (connection.id)}
						<span class="row flex-wrap gap-y-1 py-2">
							<ConnectionLine {connection} />
						</span>
					{/each}
				</a>
			{/if}
		</div>
	{/if}
{/if}
