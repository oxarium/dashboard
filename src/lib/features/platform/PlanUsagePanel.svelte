<script lang="ts">
	import Card from '#lib/components/common/Card.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Skeleton } from '#lib/components/ui/skeleton/index.js';
	import { m } from '#lib/paraglide/messages.js';
	import { createQuery } from '@tanstack/svelte-query';
	import { planQuery, usageQuery, wibMonth } from './api.js';
	import { CLOUD_LIMITS } from './cloud-limits.js';
	import { meterLabel, planName, quantityText } from './text.js';

	/**
	 * The workspace's plan beside its projects: which plan, and this month's use of what the plan
	 * includes, each as a bar. The whole account of it is the plan page.
	 */
	let { workspaceId, href, owner }: { workspaceId: string; href: string; owner: boolean } =
		$props();

	const plan = createQuery(() => planQuery(workspaceId));
	const usage = createQuery(() => usageQuery(workspaceId, wibMonth()));
	// What the plan includes an amount of, or what was used at all; money is the plan page's.
	const rows = $derived(
		(usage.data?.meters ?? [])
			.filter((row) => row.unit !== 'idr' && (row.included > 0 || row.quantity > 0))
			.slice(0, 6)
	);
	const share = (used: number, included: number) =>
		included > 0 ? Math.min(100, Math.round((used / included) * 100)) : 0;
</script>

{#if plan.data && plan.data.plan.plan !== 'self_host'}
	{@const current = plan.data.plan.plan}
	<Card title={m.plan_usage_title()}>
		{#snippet actions()}
			<Button {href} size="sm" variant="outline">
				{current === 'free' && owner ? m.plan_usage_upgrade() : m.plan_usage_manage()}
			</Button>
		{/snippet}
		<!-- The plan's name, set like a number that stands alone. -->
		<p class="mb-5 font-display text-stat" data-testid="plan-pill" data-plan={current}>
			{planName(current)}
		</p>
		{#if usage.isPending}
			<div class="grid gap-3" aria-busy="true">
				<Skeleton class="h-8" /><Skeleton class="h-8" /><Skeleton class="h-8" />
			</div>
		{:else if rows.length > 0}
			<ul class="grid gap-4" data-testid="plan-usage">
				{#each rows as row (row.meter)}
					{@const over = row.included > 0 && row.quantity > row.included}
					<li class="grid gap-1.5" data-meter={row.meter}>
						<span class="flex items-baseline justify-between gap-3 text-[13px]">
							<span class="font-medium">{meterLabel(row.meter)}</span>
							<span class="text-gray-11">
								{row.included > 0
									? m.plan_usage_of({
											used: quantityText(row.unit, row.quantity),
											included: quantityText(row.unit, row.included)
										})
									: quantityText(row.unit, row.quantity)}
							</span>
						</span>
						{#if row.included > 0}
							<span class="h-1.5 overflow-hidden rounded-full bg-gray-4" aria-hidden="true">
								<span
									class={['block h-full rounded-full', over ? 'bg-amber' : 'bg-gray-9']}
									style:width="{share(row.quantity, row.included)}%"
								></span>
							</span>
						{/if}
					</li>
				{/each}
			</ul>
			{#if rows.some((row) => row.included > 0 && row.quantity > row.included)}
				<p
					class="mt-4 flex items-center gap-2 text-[13px] text-gray-11"
					data-testid="plan-usage-over"
				>
					<span class="dot text-amber" aria-hidden="true"></span>
					{m.plan_usage_over()}
				</p>
			{/if}
		{:else if CLOUD_LIMITS[current]}
			<!-- Nothing used yet: what the plan keeps of a database, from the plan table. -->
			{@const limits = CLOUD_LIMITS[current]!}
			<ul class="grid gap-1.5 text-[13px] text-gray-11" data-testid="plan-includes">
				<li>
					{limits.pitrDays === 1
						? m.plan_fact_pitr_one()
						: m.plan_fact_pitr_many({ days: limits.pitrDays })}
				</li>
				<li>{m.plan_fact_backups({ days: limits.backupDays })}</li>
			</ul>
		{/if}
	</Card>
{/if}
