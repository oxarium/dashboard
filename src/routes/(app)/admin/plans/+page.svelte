<script lang="ts">
	import Card from '#lib/components/common/Card.svelte';
	import PageHeader from '#lib/components/common/PageHeader.svelte';
	import QueryError from '#lib/components/common/QueryError.svelte';
	import RowsSkeleton from '#lib/components/common/RowsSkeleton.svelte';
	import * as Table from '#lib/components/ui/table/index.js';
	import { adminPlansQuery } from '#lib/features/admin/api.js';
	import PlanPill from '#lib/features/platform/PlanPill.svelte';
	import { priceText } from '#lib/features/platform/text.js';
	import { formatNumber, minorMoney } from '#lib/i18n/format.js';
	import { IN_CARD } from '#lib/components/data/table-in-card.js';
	import { m } from '#lib/paraglide/messages.js';
	import { createQuery } from '@tanstack/svelte-query';

	const plans = createQuery(() => adminPlansQuery());

	type Plan = Parameters<typeof priceText>[0];
	// Operators see both prices of a paid plan: "Rp 60,000 · $20 per month for the workspace".
	const bothPrices = (plan: Plan): string => {
		if (plan.plan === 'enterprise' || plan.prices.IDR === 0) return priceText(plan, 'IDR');
		const price = `${minorMoney(plan.prices.IDR, 'IDR')} · ${minorMoney(plan.prices.USD, 'USD')}`;
		return plan.price_per === 'project'
			? m.platform_price_per_project({ price })
			: m.platform_price_per_workspace({ price });
	};
</script>

<PageHeader title={m.admin_plans()} />

{#if plans.isError}
	<QueryError error={plans.error} retry={() => plans.refetch()} />
{:else}
	<Card
		title={m.admin_plans()}
		count={plans.data ? formatNumber(plans.data.data.length) : undefined}
		flush
	>
		{#if plans.isPending}
			<div class="px-5"><RowsSkeleton rows={4} columns={4} /></div>
		{:else}
			<Table.Root class={IN_CARD}>
				<Table.Header>
					<Table.Row class="hover:bg-transparent">
						<Table.Head>{m.admin_col_plan()}</Table.Head>
						<Table.Head>{m.admin_col_tier()}</Table.Head>
						<Table.Head>{m.admin_col_price()}</Table.Head>
						<Table.Head class="text-right">{m.admin_col_fee()}</Table.Head>
					</Table.Row>
				</Table.Header>
				<Table.Body>
					{#each plans.data.data as plan (plan.plan)}
						<Table.Row>
							<Table.Cell><PlanPill plan={plan.plan} /></Table.Cell>
							<Table.Cell class="text-gray-11">
								{plan.tier === 'paid' ? m.admin_tier_paid() : m.admin_tier_free()}
							</Table.Cell>
							<Table.Cell>{bothPrices(plan)}</Table.Cell>
							<Table.Cell class="text-right tabular-nums">
								{plan.fee_rate > 0 ? `${formatNumber(plan.fee_rate * 100)} %` : ''}
							</Table.Cell>
						</Table.Row>
					{/each}
				</Table.Body>
			</Table.Root>
		{/if}
	</Card>
{/if}
