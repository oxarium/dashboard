<script lang="ts">
	import { money, formatNumber } from '#lib/i18n/format.js';
	import { m } from '#lib/paraglide/messages.js';
	import CpuIcon from '@lucide/svelte/icons/cpu';
	import DownloadIcon from '@lucide/svelte/icons/download';
	import HistoryIcon from '@lucide/svelte/icons/history';
	import PercentIcon from '@lucide/svelte/icons/percent';
	import { createQuery } from '@tanstack/svelte-query';
	import { computeSizesQuery, type PlatformPlan, type PlatformPlanName } from './api.js';
	import { CLOUD_LIMITS } from './cloud-limits.js';
	import { planName } from './text.js';

	/**
	 * The plans as a choice between cards: what each costs and what it comes with, one of them
	 * chosen. The price and the fee are the server's (`GET /v1/plans`), the size's numbers too
	 * (`GET /v1/compute/sizes`); the days are prd.md's until the plan row carries them.
	 */
	let {
		plans,
		value = $bindable(),
		name = 'plan'
	}: { plans: PlatformPlan[]; value: PlatformPlanName | undefined; name?: string } = $props();

	const sizes = createQuery(() => computeSizesQuery());
	const sizeLabel = (size: string) =>
		sizes.data?.data.find((s) => s.name === size)?.label.replace(/ RAM$/, '');

	const facts = (plan: PlatformPlan) => {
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
	};
</script>

<div role="radiogroup" class="grid gap-3 sm:grid-cols-2">
	{#each plans as plan (plan.plan)}
		<label
			class="relative grid cursor-pointer content-start gap-4 rounded-lg border border-input bg-sheet p-4 has-checked:border-accent-9 has-checked:bg-accent-subtle has-focus-visible:ring-2 has-focus-visible:ring-ring"
			data-plan={plan.plan}
		>
			<span class="flex items-center justify-between gap-3">
				<span class="font-semibold">{planName(plan.plan)}</span>
				<input
					type="radio"
					{name}
					value={plan.plan}
					bind:group={value}
					class="size-4 accent-(--accent-9) outline-none"
				/>
			</span>
			<span class="grid gap-0.5">
				<span class="text-2xl font-semibold tracking-tight" data-testid="plan-price">
					{money(plan.price_idr, 'IDR')}
				</span>
				{#if plan.price_idr > 0}
					<span class="text-[13px] text-gray-11">
						{plan.price_per === 'project'
							? m.plan_per_project_month()
							: m.plan_per_workspace_month()} · {m.plan_paid_upfront()}
					</span>
				{/if}
			</span>
			<ul class="grid gap-2 text-sm">
				{#each facts(plan) as fact (fact.id)}
					<li class="flex items-start gap-2.5" data-fact={fact.id}>
						<fact.icon class="mt-0.5 size-4 shrink-0 text-id-sea-text" aria-hidden="true" />
						<span>{fact.text}</span>
					</li>
				{/each}
			</ul>
		</label>
	{/each}
</div>
