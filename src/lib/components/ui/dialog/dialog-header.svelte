<script lang="ts">
	import { cn, type WithElementRef } from '#lib/utils.js';
	import type { HTMLAttributes } from 'svelte/elements';

	let {
		ref = $bindable(null),
		class: className,
		children,
		...restProps
	}: WithElementRef<HTMLAttributes<HTMLDivElement>> = $props();
</script>

<div
	bind:this={ref}
	data-slot="dialog-header"
	class={cn(
		// Stands still at the top of a scrolling dialog: top-0 is the padding edge (sticky counts
		// from inside the padding); the shadow covers the padding above it, pb-3 the text below it.
		'sticky top-0 z-10 -mb-3 flex flex-col gap-2 bg-popover pb-3 shadow-[0_-1.25rem_0_var(--popover)]',
		className
	)}
	{...restProps}
>
	{@render children?.()}
</div>
