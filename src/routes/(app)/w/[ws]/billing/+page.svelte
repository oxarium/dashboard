<script lang="ts">
	import BillingError from '#lib/features/billing/BillingError.svelte';
	import EmptyState from '#lib/components/common/EmptyState.svelte';
	import PageHeader from '#lib/components/common/PageHeader.svelte';
	import PillarUnavailable from '#lib/components/common/PillarUnavailable.svelte';
	import { Skeleton } from '#lib/components/ui/skeleton/index.js';
	import * as Table from '#lib/components/ui/table/index.js';
	import { workspaceBillingQuery } from '#lib/features/billing/api.js';
	import ConnectionView from '#lib/features/billing/ConnectionView.svelte';
	import SignInFirst from '#lib/features/billing/SignInFirst.svelte';
	import { workspaceAuthQuery } from '#lib/features/enduser/api.js';
	import { useShell } from '#lib/features/shell/context.svelte.js';
	import { change, compactMoney, formatNumber, money } from '#lib/i18n/format.js';
	import { m } from '#lib/paraglide/messages.js';
	import { to } from '#lib/routes.js';
	import { cn } from '#lib/utils.js';
	import TrendingDownIcon from '@lucide/svelte/icons/trending-down';
	import TrendingUpIcon from '@lucide/svelte/icons/trending-up';
	import { createQuery } from '@tanstack/svelte-query';

	const shell = useShell();
	const ws = $derived(shell.workspace!);
	// With sign-in off the API refuses the question (409): say so without asking.
	const auth = createQuery(() => ({
		...workspaceAuthQuery(ws.id),
		enabled: shell.has('billing')
	}));
	const off = $derived(auth.data?.enabled === false);
	const summary = createQuery(() => ({
		...workspaceBillingQuery(ws.id),
		enabled: shell.has('billing') && auth.data?.enabled === true
	}));
	// Most revenue first: the projects that matter lead the table. The server lists every
	// project; one with nothing to show (no money, no subscriptions, nothing to review) is left out.
	const projects = $derived(
		(summary.data?.by_project ?? [])
			.filter(
				(row) =>
					row.revenue.last_30d > 0 ||
					row.revenue.today > 0 ||
					row.active_subscriptions > 0 ||
					row.awaiting_review > 0
			)
			.toSorted((a, b) => b.revenue.last_30d - a.revenue.last_30d)
	);
</script>

<svelte:head><title>{m.nav_payments()} · {ws.name}</title></svelte:head>

{#if !shell.has('billing')}
	<PillarUnavailable name={m.nav_payments()} />
{:else}
	<PageHeader title={m.nav_payments()} />
	{#key ws.id}
		<div class="grid gap-8">
			<section class="grid gap-4" aria-labelledby="billing-revenue">
				<h2 id="billing-revenue" class="text-sm font-medium">{m.billing_ws_revenue()}</h2>
				{#if off}
					<SignInFirst />
				{:else if auth.isError}
					<BillingError error={auth.error} retry={() => auth.refetch()} />
				{:else if summary.isPending}
					<div class="grid gap-4" aria-busy="true">
						<Skeleton class="h-20 max-w-sm rounded-xl" />
						<Skeleton class="h-40 rounded-xl" />
					</div>
				{:else if summary.isError}
					<BillingError error={summary.error} retry={() => summary.refetch()} />
				{:else if projects.length === 0}
					<EmptyState icon="credit-card" title={m.billing_ws_empty()} />
				{:else}
					<dl class="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
						{#each summary.data.by_currency as total (total.currency)}
							{@const delta = change(total.revenue.last_30d, total.revenue.previous_30d)}
							{@const up = total.revenue.last_30d >= total.revenue.previous_30d}
							<div class="flex min-w-0 flex-col-reverse gap-1">
								<dt class="truncate text-[13px] text-gray-11">
									{m.billing_ws_last_30d({ currency: total.currency })}
								</dt>
								<dd class="grid gap-0.5">
									<span class="truncate text-2xl font-semibold tracking-tight">
										{compactMoney(total.revenue.last_30d, total.currency)}
									</span>
									<span
										class={cn(
											'flex h-4 items-center gap-1 text-xs font-medium',
											up ? 'text-success-text' : 'text-danger-text'
										)}
									>
										{#if delta}
											{#if up}
												<TrendingUpIcon class="size-3.5" aria-hidden="true" />
											{:else}
												<TrendingDownIcon class="size-3.5" aria-hidden="true" />
											{/if}
											{delta}
											<span class="sr-only">{m.analytics_vs_previous()}</span>
										{/if}
									</span>
								</dd>
							</div>
						{/each}
					</dl>
					<div>
						<Table.Root>
							<Table.Header>
								<Table.Row class="hover:bg-transparent">
									<Table.Head>{m.ledger_project()}</Table.Head>
									<Table.Head class="text-right">{m.billing_ws_col_30d()}</Table.Head>
									<Table.Head class="hidden text-right sm:table-cell">
										{m.billing_ws_col_today()}
									</Table.Head>
									<Table.Head class="hidden text-right md:table-cell">
										{m.billing_tab_subscriptions()}
									</Table.Head>
									<Table.Head class="text-right">{m.billing_ws_col_review()}</Table.Head>
								</Table.Row>
							</Table.Header>
							<Table.Body>
								{#each projects as row (`${row.project_id}:${row.currency}`)}
									<Table.Row>
										<Table.Cell class="max-w-56">
											<a
												href={to.projectBilling(ws.slug, row.project_id)}
												class="block w-fit max-w-full truncate rounded font-medium underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
											>
												{row.name}
											</a>
										</Table.Cell>
										<Table.Cell class="text-right whitespace-nowrap tabular-nums">
											{money(row.revenue.last_30d, row.currency)}
										</Table.Cell>
										<Table.Cell
											class="hidden text-right whitespace-nowrap text-gray-11 tabular-nums sm:table-cell"
										>
											{money(row.revenue.today, row.currency)}
										</Table.Cell>
										<Table.Cell class="hidden text-right text-gray-11 tabular-nums md:table-cell">
											{formatNumber(row.active_subscriptions)}
										</Table.Cell>
										<Table.Cell class="text-right tabular-nums">
											{#if row.awaiting_review > 0}
												<a
													href={to.projectBilling(ws.slug, row.project_id, 'payments')}
													class="rounded font-medium text-warning-text underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
													aria-label={m.billing_ws_review_named({
														count: row.awaiting_review,
														project: row.name
													})}
												>
													{formatNumber(row.awaiting_review)}
												</a>
											{:else}
												<span class="text-gray-10">0</span>
											{/if}
										</Table.Cell>
									</Table.Row>
								{/each}
							</Table.Body>
						</Table.Root>
					</div>
				{/if}
			</section>

			<section class="grid gap-4" aria-labelledby="billing-defaults">
				<div class="grid gap-1">
					<h2 id="billing-defaults" class="text-sm font-medium">{m.billing_ws_providers()}</h2>
					<p class="text-sm text-gray-11">{m.billing_ws_providers_note()}</p>
				</div>
				<ConnectionView owner={{ kind: 'workspace', id: ws.id, name: ws.name }} />
			</section>
		</div>
	{/key}
{/if}
