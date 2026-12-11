<script lang="ts" generics="T">
	import type { Snippet } from 'svelte';

	/**
	 * Fixed-row-height virtual list: only rows near the viewport are in the DOM.
	 * Calls `onend` when the user scrolls close to the bottom (infinite loading).
	 */
	let {
		items,
		rowHeight,
		key,
		row,
		footer,
		overscan = 8,
		label,
		onend,
		class: className = ''
	}: {
		items: T[];
		rowHeight: number;
		key: (item: T) => string;
		row: Snippet<[T, number]>;
		footer?: Snippet;
		overscan?: number;
		label: string;
		onend?: () => void;
		class?: string;
	} = $props();

	let scrollTop = $state(0);
	let viewport = $state(0);

	const start = $derived(Math.max(0, Math.floor(scrollTop / rowHeight) - overscan));
	const end = $derived(
		Math.min(items.length, Math.ceil((scrollTop + viewport) / rowHeight) + overscan)
	);
	const visible = $derived(items.slice(start, end));

	$effect(() => {
		// Near the end (or the list is shorter than the viewport): ask for more.
		if (onend && items.length > 0 && end >= items.length - overscan) onend();
	});
</script>

<div
	role="list"
	aria-label={label}
	class="relative overflow-y-auto {className}"
	bind:clientHeight={viewport}
	onscroll={(event) => (scrollTop = event.currentTarget.scrollTop)}
>
	<div style:height="{items.length * rowHeight}px" class="relative">
		{#each visible as item, i (key(item))}
			<div
				role="listitem"
				class="absolute inset-x-0"
				style:top="{(start + i) * rowHeight}px"
				style:height="{rowHeight}px"
			>
				{@render row(item, start + i)}
			</div>
		{/each}
	</div>
	{@render footer?.()}
</div>
