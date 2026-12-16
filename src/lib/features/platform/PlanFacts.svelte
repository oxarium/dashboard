<script lang="ts">
	import { formatNumber, minorMoney } from '#lib/i18n/format.js';
	import { m } from '#lib/paraglide/messages.js';
	import CpuIcon from '@lucide/svelte/icons/cpu';
	import DownloadIcon from '@lucide/svelte/icons/download';
	import HistoryIcon from '@lucide/svelte/icons/history';
	import PercentIcon from '@lucide/svelte/icons/percent';
	import { createQuery } from '@tanstack/svelte-query';
	import { computeSizesQuery, type Currency, type PlatformPlan } from './api.js';
	import { CLOUD_LIMITS } from './cloud-limits.js';

	/**
	 * What a plan costs and comes with, the same wherever a plan is shown as a card. The price
	 * and the fee are the server's, the size's numbers too (`GET /v1/compute/sizes`); the days
	 * are prd.md's until the plan row carries them. The price is in the currency asked for, else
	 * the one the plan was read in.
	 */
	let { plan, currency }: { plan: PlatformPlan; currency?: Currency } = $props();
	const paysIn = $derived(currency ?? plan.currency ?? 'IDR');
	const price = $derived(plan.prices[paysIn]);

	const sizes = createQuery(() => computeSizesQuery());
	const sizeLabel = (size: string) =>
		sizes.data?.data.find((s) => s.name === size)?.label.replace(/ RAM$/, '');

	const facts = $derived.by(() => {
		const limits = CLOUD_LIMITS[plan.plan];
		const size = limits && sizeLabel(limits.size);
		return [
			...(limits && size
				? [
						{
							id: 'compute',
							icon: CpuIcon,
							text: limits.selectable
								? m.plan_fact_compute_included({ size })
								: m.plan_fact_compute_fixed({ size })
						}
					]
				: []),
			...(limits
				? [
						{
							id: 'pitr',
							icon: HistoryIcon,
							text:
								limits.pitrDays === 1
									? m.plan_fact_pitr_one()
									: m.plan_fact_pitr_many({ days: limits.pitrDays })
						},
						{
							id: 'backups',
							icon: DownloadIcon,
							text: m.plan_fact_backups({ days: limits.backupDays })
						}
					]
				: []),
			...(plan.fee_rate > 0
				? [
						{
							id: 'fee',
							icon: PercentIcon,
							text: m.platform_fee_rate({ rate: formatNumber(plan.fee_rate * 100) })
						}
					]
				: [])
		];
	});
</script>

<span class="grid gap-0.5">
	<span
		class="font-display text-[28px] leading-9 tracking-[-0.01em] tabular-nums"
		data-testid="plan-price"
	>
		{minorMoney(price, paysIn)}
	</span>
	{#if price > 0}
		<span class="text-[13px] text-gray-11">
			{plan.price_per === 'project' ? m.plan_per_project_month() : m.plan_per_workspace_month()} · {m.plan_paid_upfront()}
		</span>
	{/if}
</span>
<ul class="grid gap-2 text-sm">
	{#each facts as fact (fact.id)}
		<li class="flex items-start gap-2.5" data-fact={fact.id}>
			<fact.icon class="mt-0.5 size-4 shrink-0 text-id-sea-text" aria-hidden="true" />
			<span>{fact.text}</span>
		</li>
	{/each}
</ul>
