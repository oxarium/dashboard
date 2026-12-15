<script lang="ts">
	import PageHeader from '#lib/components/common/PageHeader.svelte';
	import QueryError from '#lib/components/common/QueryError.svelte';
	import RowsSkeleton from '#lib/components/common/RowsSkeleton.svelte';
	import * as Table from '#lib/components/ui/table/index.js';
	import { adminPlansQuery } from '#lib/features/admin/api.js';
	import PlanPill from '#lib/features/platform/PlanPill.svelte';
	import { priceText } from '#lib/features/platform/text.js';
	import { formatNumber } from '#lib/i18n/format.js';
	import { m } from '#lib/paraglide/messages.js';
	import { createQuery } from '@tanstack/svelte-query';

	const plans = createQuery(() => adminPlansQuery());
</script>

<PageHeader title={m.admin_plans()} />

{#if plans.isPending}
	<RowsSkeleton rows={4} columns={4} />
{:else if plans.isError}
	<QueryError error={plans.error} retry={() => plans.refetch()} />
{:else}
	<div class="overflow-x-auto">
		<Table.Root>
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
						<Table.Cell>{priceText(plan)}</Table.Cell>
						<Table.Cell class="text-right tabular-nums">
							{plan.fee_rate > 0 ? `${formatNumber(plan.fee_rate * 100)} %` : ''}
						</Table.Cell>
					</Table.Row>
				{/each}
			</Table.Body>
		</Table.Root>
	</div>
{/if}
