<script lang="ts">
	import type { PlatformPlan, PlatformPlanName } from '#lib/features/platform/api.js';
	import { planFacts, planName, priceText } from '#lib/features/platform/text.js';

	/**
	 * The plans as a choice between cards: what each costs and what it comes with, one of them
	 * chosen. Every number is the server's (`GET /v1/plans`).
	 */
	let {
		plans,
		value = $bindable(),
		name = 'plan'
	}: { plans: PlatformPlan[]; value: PlatformPlanName | undefined; name?: string } = $props();
</script>

<div role="radiogroup" class="grid gap-3 sm:grid-cols-2">
	{#each plans as plan (plan.plan)}
		<label
			class="relative grid cursor-pointer content-start gap-3 rounded-lg border border-input bg-sheet p-4 has-checked:border-accent-9 has-checked:bg-accent-subtle has-focus-visible:ring-2 has-focus-visible:ring-ring"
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
			<span class="text-sm">{priceText(plan)}</span>
			<ul class="grid gap-1 text-sm text-gray-11">
				{#each planFacts(plan) as fact (fact)}
					<li>{fact}</li>
				{/each}
			</ul>
		</label>
	{/each}
</div>
