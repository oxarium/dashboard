<script lang="ts">
	import { cn } from '#lib/utils.js';

	/** A few headline figures in one line, as the vital line writes them: the number, then its word. */
	let {
		stats,
		class: className
	}: {
		stats: [Stat, Stat, Stat, Stat];
		class?: string;
	} = $props();

	type Stat = { label: string; value: string };
</script>

<dl class={cn('flex flex-wrap items-baseline gap-x-7 gap-y-1', className)}>
	{#each stats as stat (stat.label)}
		<div class="flex flex-row-reverse items-baseline gap-1.5">
			<dt class="text-gray-11">{stat.label}</dt>
			<dd class="text-lg font-medium whitespace-nowrap">{stat.value}</dd>
		</div>
	{/each}
</dl>
