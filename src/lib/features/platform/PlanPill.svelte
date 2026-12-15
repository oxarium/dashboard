<script lang="ts">
	import type { PlatformPlanName } from './api.js';
	import { planName } from './text.js';

	/**
	 * The plan a workspace is on, as a small label. A paid plan wears violet, the hue of billing
	 * in the sidebar; the free one stays grey. Not blue: nothing here can be pressed.
	 */
	let { plan }: { plan: PlatformPlanName } = $props();
	const paid = $derived(plan !== 'free' && plan !== 'self_host');
</script>

<span
	class={[
		'inline-flex h-5 shrink-0 items-center rounded-full px-2 text-xs font-medium whitespace-nowrap',
		paid ? 'bg-id-violet-subtle text-id-violet-text' : 'bg-gray-3 text-gray-11'
	]}
	data-testid="plan-pill"
	data-plan={plan}
>
	{planName(plan)}
</span>
