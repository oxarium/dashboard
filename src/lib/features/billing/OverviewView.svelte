<script lang="ts">
	import BillingError from './BillingError.svelte';
	import type { ResolvedPathname } from '$app/types';
	import AreaChart from '#lib/components/charts/AreaChart.svelte';
	import EmptyState from '#lib/components/common/EmptyState.svelte';
	import Card from '#lib/components/common/Card.svelte';
	import RelativeTime from '#lib/components/common/RelativeTime.svelte';
	import StatusBadge from '#lib/features/fleet/StatusBadge.svelte';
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
	import { createInfiniteQuery, createQuery } from '@tanstack/svelte-query';
	import { billingSummaryQuery, paymentsQuery } from './api';
	import ConnectionLine from './ConnectionLine.svelte';
	import { lastDays, paymentStatusView } from './labels';

	/** Money coming in: the last 30 days, what needs attention, where it goes. */
	let {
		projectId,
		environmentId,
		connectionHref,
		paymentsHref,
		onreview
	}: {
		projectId: string;
		environmentId: string;
		connectionHref: ResolvedPathname;
		/** The Payments tab. */
		paymentsHref: ResolvedPathname;
		/** Opens the payments waiting for a decision. */
		onreview: () => void;
	} = $props();

	const shell = useShell();
	const admin = $derived(shell.can('admin'));
	const summary = createQuery(() => billingSummaryQuery(projectId, environmentId));

	// The latest payments, the first page the Payments tab also asks for.
	const payments = createInfiniteQuery(() => ({
		...paymentsQuery(projectId, environmentId, { status: '', search: '' }),
		enabled: shell.can('developer')
	}));
	const latest = $derived((payments.data?.pages[0]?.data ?? []).slice(0, 8));
	const LINK =
		'rounded-sm text-[13px] text-gray-11 underline-offset-4 outline-none hover:text-foreground hover:underline focus-visible:ring-2 focus-visible:ring-ring';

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
		<!-- What came in leads; what waits, the month in figures and where the money goes stand in
		     the rail; from whom runs across under both. -->
		<div class="grid items-start gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(19rem,1fr)]">
			<div class="grid min-w-0 gap-6">
				<Card title={m.billing_revenue_30d()} flush>
					<div class="px-5 pt-4 pb-2">
						<!-- Money as a thin grey line; counts elsewhere are terracotta bars. -->
						<AreaChart
							kind="line"
							{points}
							name={m.billing_paid_per_day()}
							format={(value) => money(value, data.currency)}
							tick={(value) => compactMoney(value, data.currency)}
							when={dayMonth}
							whenLong={shortDate}
							height={180}
						>
							{#snippet header()}
								<p class="flex flex-wrap items-baseline gap-x-3">
									<span class="font-display text-stat wrap-anywhere tabular-nums">
										{money(data.revenue.last_30d, data.currency)}
									</span>
									{#if delta}
										<span class="text-[13px] text-gray-11">
											<span class="font-medium text-foreground">{delta}</span>
											{m.billing_vs_previous()}
										</span>
									{/if}
								</p>
							{/snippet}
						</AreaChart>
					</div>
				</Card>
			</div>

			<div class="grid min-w-0 gap-6 max-lg:contents">
				{#if data.awaiting_review > 0}
					<Card
						class="max-lg:order-first"
						title={m.billing_needs_review()}
						count={formatNumber(data.awaiting_review)}
					>
						<div class="flex flex-wrap items-center gap-3" role="status">
							<p class="min-w-0 flex-1 text-[13px]">
								{m.billing_review_banner({ count: formatNumber(data.awaiting_review) })}
							</p>
							<Button size="sm" variant="outline" onclick={onreview}>
								{m.billing_review_open()}
							</Button>
						</div>
					</Card>
				{/if}
				<Card title={m.billing_last_30d()}>
					<dl
						class="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1.5 text-[13px]"
						data-testid="billing-month"
					>
						<dt class="text-gray-11">{m.billing_stat_today()}</dt>
						<dd class="text-right tabular-nums">{money(data.revenue.today, data.currency)}</dd>
						<dt class="text-gray-11">{m.billing_stat_paid()}</dt>
						<dd class="text-right tabular-nums">{formatNumber(data.payments.paid_30d)}</dd>
						<dt class="text-gray-11">{m.billing_stat_failed()}</dt>
						<dd
							class={[
								'text-right tabular-nums',
								data.payments.failed_30d > 0 && 'text-danger-text'
							]}
						>
							{formatNumber(data.payments.failed_30d)}
						</dd>
						<dt class="text-gray-11">{m.billing_stat_subscriptions()}</dt>
						<dd class="text-right tabular-nums">{formatNumber(data.active_subscriptions)}</dd>
					</dl>
				</Card>
				{#if data.connections.length > 0}
					<Card title={m.billing_tab_connection()} flush>
						<a
							href={connectionHref}
							class="rows block rounded-b-lg outline-none focus-visible:ring-2 focus-visible:ring-ring"
						>
							{#each data.connections as connection (connection.id)}
								<span class="row flex-wrap gap-y-1 py-2 text-[13px]">
									<ConnectionLine {connection} />
								</span>
							{/each}
						</a>
					</Card>
				{/if}
			</div>
			<!-- The latest payments across the page, under the chart and the rail. -->
			{#if latest.length > 0}
				<Card class="lg:col-span-2" title={m.billing_tab_payments()} flush>
					{#snippet actions()}
						<a href={paymentsHref} class={LINK}>{m.billing_all_payments()}</a>
					{/snippet}
					<ul class="rows" data-testid="billing-latest">
						{#each latest as payment (payment.id)}
							<li class="row min-h-10 gap-3 text-[13px]">
								<span class="min-w-0 flex-1 truncate">
									<span class="font-medium">{payment.product_name}</span>
									<span class="text-gray-11">{payment.customer_email ?? ''}</span>
								</span>
								<span class="w-28 shrink-0 text-right tabular-nums">
									{money(payment.amount, payment.currency)}
								</span>
								<span class="hidden w-28 shrink-0 sm:flex">
									<StatusBadge view={paymentStatusView(payment.status)} />
								</span>
								<RelativeTime
									iso={payment.created_at}
									class="w-20 shrink-0 text-right text-gray-11 tabular-nums"
								/>
							</li>
						{/each}
					</ul>
				</Card>
			{/if}
		</div>
	{/if}
{/if}
