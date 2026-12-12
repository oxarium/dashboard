<script lang="ts">
	import { cn, type WithElementRef, type WithoutChildren } from '#lib/utils.js';
	import type { HTMLAttributes } from 'svelte/elements';

	let {
		ref = $bindable(null),
		class: className,
		...restProps
	}: WithoutChildren<WithElementRef<HTMLAttributes<HTMLDivElement>>> = $props();
</script>

<div
	bind:this={ref}
	data-slot="skeleton"
	class={cn(
		'animate-shimmer rounded-md bg-[linear-gradient(90deg,var(--gray-3)_25%,var(--gray-4)_50%,var(--gray-3)_75%)] bg-[length:200%_100%]',
		className
	)}
	{...restProps}
></div>
