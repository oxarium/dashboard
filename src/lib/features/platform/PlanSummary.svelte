<script lang="ts">
	import Meter from '#lib/components/data/Meter.svelte';
	import RelativeTime from '#lib/components/common/RelativeTime.svelte';
	import StatePill from '#lib/components/common/StatePill.svelte';
	import { Skeleton } from '#lib/components/ui/skeleton/index.js';
	import { inTimeZone, minorMoney, shortDate } from '#lib/i18n/format.js';
	import { m } from '#lib/paraglide/messages.js';
	import ArrowRightIcon from '@lucide/svelte/icons/arrow-right';
	import type { WorkspacePlan, WorkspaceUsage } from './api';
	import { meterLabel, planName, quantityText } from './text';

	/**
	 * The plan at the top of a data page: its name in the display serif beside this month's use of
	 * what it includes, then one quiet line of facts and the way to the plan page.
	 */
	let {
		plan,
		usage,
		resets,
		href
	}: {
		plan: WorkspacePlan;
		/** This month's use; absent while it loads. */
		usage?: WorkspaceUsage;
		/** When the month's allowance starts over. */
		resets: string;
		href: string;
	} = $props();

	const paysIn = $derived(plan.currency ?? 'IDR');
	// What the plan includes an amount of: the meters worth a bar (at most three columns).
	const meters = $derived(
		(usage?.meters ?? []).filter((row) => row.unit !== 'idr' && row.included > 0).slice(0, 3)
	);
	// The month is counted in WIB: it starts over on the 1st there, wherever the reader is.
	const resetDay = $derived(inTimeZone({ dateStyle: 'medium' }, 'Asia/Jakarta')(resets));
	const share = (used: number, included: number) => (included > 0 ? (used / included) * 100 : 0);
</script>

<section
	aria-labelledby="plan-summary"
	class="grid gap-5 rounded-lg border border-line bg-sheet p-5 shadow-(--elev-sm)"
	data-testid="plan-summary"
>
	<div class="grid gap-6">
		<div class="grid content-start gap-1">
			<h2
				id="plan-summary"
				class="text-[11px] font-medium tracking-[0.14em] text-gray-11 uppercase"
			>
				{m.plan_usage_title()}
			</h2>
			<p
				class="font-display text-[2.75rem] leading-none tracking-[-0.02em]"
				data-plan={plan.plan.plan}
			>
				{planName(plan.plan.plan)}
			</p>
		</div>
		{#if !usage}
			<div class="grid gap-4 sm:grid-cols-2" aria-busy="true">
				<Skeleton class="h-12" /><Skeleton class="h-12" />
			</div>
		{:else if meters.length > 0}
			<div class="grid gap-x-10 gap-y-5 sm:grid-cols-2 xl:grid-cols-3" data-testid="plan-meters">
				{#each meters as row (row.meter)}
					<Meter
						label={meterLabel(row.meter)}
						used={quantityText(row.unit, row.quantity)}
						limit={quantityText(row.unit, row.included)}
						share={share(row.quantity, row.included)}
						over={row.quantity > row.included}
						testid="meter-{row.meter}"
					/>
				{/each}
			</div>
		{/if}
	</div>
	<div
		class="flex flex-wrap items-center gap-x-6 gap-y-2 border-t border-line pt-4 text-[13px] text-gray-11"
	>
		{#if plan.status === 'grace'}
			<StatePill tone="waiting">{m.platform_status_grace()}</StatePill>
		{:else if plan.status === 'suspended'}
			<StatePill tone="broken">{m.platform_status_suspended()}</StatePill>
		{/if}
		{#if plan.period_end}
			<span>{m.platform_paid_until({ date: shortDate(plan.period_end) })}</span>
		{/if}
		{#if plan.credit !== undefined}
			<span class="tabular-nums">
				{m.platform_credit({ amount: minorMoney(plan.credit, paysIn) })}
			</span>
		{/if}
		{#if meters.length > 0}
			<span>{m.plan_resets({ date: resetDay })}</span>
		{/if}
		{#if usage?.as_of}
			<span>{m.platform_as_of()} <RelativeTime iso={usage.as_of} /></span>
		{/if}
		<a
			{href}
			class="ml-auto inline-flex items-center gap-1 rounded-sm font-medium text-foreground outline-none hover:text-accent-text focus-visible:ring-2 focus-visible:ring-ring"
		>
			{m.plan_and_billing()}
			<ArrowRightIcon class="size-3.5" aria-hidden="true" />
		</a>
	</div>
</section>
