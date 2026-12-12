<script lang="ts">
	import { cn } from '#lib/utils.js';

	/** Four headline figures in one card: two by two on a phone, one row from `sm`. */
	let {
		stats,
		class: className
	}: {
		stats: [Stat, Stat, Stat, Stat];
		class?: string;
	} = $props();

	type Stat = { label: string; value: string };
</script>

<dl class={cn('grid grid-cols-2 card sm:grid-cols-4', className)}>
	{#each stats as stat, index (stat.label)}
		<div
			class={cn(
				'flex min-w-0 flex-col-reverse gap-0.5 px-4 py-3',
				index % 2 === 1 && 'border-l border-line',
				index >= 2 && 'border-t border-line sm:border-t-0',
				index === 2 && 'sm:border-l'
			)}
		>
			<dt class="truncate text-[13px] text-gray-11">{stat.label}</dt>
			<dd class="truncate text-xl font-semibold tracking-tight">{stat.value}</dd>
		</div>
	{/each}
</dl>
