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
		// Stands still at the top of a scrolling dialog; the shadow covers the padding above it.
		'sticky top-5 z-10 flex flex-col gap-2 bg-popover shadow-[0_-1.25rem_0_var(--popover)]',
		className
	)}
	{...restProps}
>
	{@render children?.()}
</div>
