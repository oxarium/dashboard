<script lang="ts">
	import { cn, type WithElementRef } from '#lib/utils.js';
	import type { HTMLTableAttributes } from 'svelte/elements';

	let {
		ref = $bindable(null),
		class: className,
		card = false,
		children,
		...restProps
	}: WithElementRef<HTMLTableAttributes> & {
		/** A list that is the page's content: framed as a card, light header row, roomy rows. */
		card?: boolean;
	} = $props();
</script>

<div
	data-slot="table-container"
	class={cn('relative w-full overflow-x-auto', card && 'table-card')}
>
	<table
		bind:this={ref}
		data-slot="table"
		class={cn('w-full caption-bottom text-base', className)}
		{...restProps}
	>
		{@render children?.()}
	</table>
</div>
