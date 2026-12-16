<script lang="ts">
	import { percentOf } from '#lib/i18n/format.js';

	/**
	 * A row's share of the whole: a terracotta bar on a light track, and the percentage. Past the
	 * whole (`share` above 1, a meter over its allowance) the bar is full and amber, and the
	 * percentage says how far.
	 */
	let { share }: { share: number } = $props();
	const clamped = $derived(Math.max(0, Math.min(1, share)));
	const over = $derived(share > 1);
</script>

<span class="flex items-center gap-3">
	<span
		class="h-1.5 w-full max-w-40 min-w-16 overflow-hidden rounded-full bg-gray-4"
		aria-hidden="true"
	>
		<span
			class={['block h-full rounded-full', over ? 'bg-amber' : 'bg-accent-9']}
			style:width="{clamped > 0 ? Math.max(2, clamped * 100) : 0}%"
		></span>
	</span>
	<span class="w-12 shrink-0 text-right text-[13px] text-gray-11 tabular-nums">
		{percentOf(Math.max(0, share))}
	</span>
</span>
