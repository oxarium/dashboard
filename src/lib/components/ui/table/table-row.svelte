<script lang="ts">
	import { cn, type WithElementRef } from '#lib/utils.js';
	import type { HTMLAttributes } from 'svelte/elements';

	let {
		ref = $bindable(null),
		class: className,
		children,
		...restProps
	}: WithElementRef<HTMLAttributes<HTMLTableRowElement>> = $props();
</script>

<tr
	bind:this={ref}
	data-slot="table-row"
	class={cn(
		'border-b border-line transition-colors hover:bg-gray-2 has-aria-expanded:bg-gray-2 data-[state=selected]:bg-gray-3',
		className
	)}
	{...restProps}
>
	{@render children?.()}
</tr>
