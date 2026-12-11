<script lang="ts">
	import { cn } from '#lib/utils.js';
	import { percent } from './units';

	/**
	 * Allocated (or used) against capacity. The text carries the numbers; the bar is decoration.
	 * Above 90% the bar turns to the warning tone (it can pass 100% where the pool overcommits).
	 */
	let {
		value,
		max,
		text,
		class: className
	}: { value: number; max: number; text: string; class?: string } = $props();

	const pct = $derived(percent(value, max));
</script>

<div class={cn('grid min-w-28 gap-1', className)}>
	<span class="text-[13px] tabular-nums">{text}</span>
	<span class="h-1 overflow-hidden rounded-full bg-gray-4" aria-hidden="true">
		<span
			class={cn('block h-full rounded-full', pct >= 90 ? 'bg-warning-text' : 'bg-gray-9')}
			style:width="{Math.min(100, pct)}%"
		></span>
	</span>
</div>
