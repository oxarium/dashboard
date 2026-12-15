<script lang="ts">
	import PlanFacts from './PlanFacts.svelte';
	import type { Currency, PlatformPlan, PlatformPlanName } from './api.js';
	import { planName } from './text.js';

	/**
	 * The plans as a choice between cards: what each costs and what it comes with, one of them
	 * chosen.
	 */
	let {
		plans,
		value = $bindable(),
		currency,
		name = 'plan'
	}: {
		plans: PlatformPlan[];
		value: PlatformPlanName | undefined;
		/** The currency the prices are shown in. */
		currency?: Currency;
		name?: string;
	} = $props();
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
			<PlanFacts {plan} {currency} />
		</label>
	{/each}
</div>
