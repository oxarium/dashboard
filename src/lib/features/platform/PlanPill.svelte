<script lang="ts">
	import type { PlatformPlanName } from './api.js';
	import { planName } from './text.js';

	/**
	 * The plan a workspace is on, as a small label: a paid plan in the primary blue (lead and
	 * owner, 2026-12-15), the free one grey.
	 */
	let { plan }: { plan: PlatformPlanName } = $props();
	const paid = $derived(plan !== 'free' && plan !== 'self_host');
</script>

<span
	class={[
		'inline-flex h-5 shrink-0 items-center rounded-full px-2 text-xs font-medium whitespace-nowrap',
		paid ? 'bg-gray-3 font-medium text-foreground' : 'bg-gray-3 text-gray-11'
	]}
	data-testid="plan-pill"
	data-plan={plan}
>
	{planName(plan)}
</span>
