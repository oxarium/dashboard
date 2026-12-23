<script lang="ts">
	import { cn, type WithElementRef } from '#lib/utils.js';
	import type { HTMLTableAttributes } from 'svelte/elements';
	import { onCard } from '#lib/components/common/surface.js';
	import { IN_CARD } from '#lib/components/data/table-in-card.js';
	import Paged, { type More } from './Paged.svelte';

	let {
		ref = $bindable(null),
		class: className,
		card: _card = false,
		more,
		perPage,
		children,
		...restProps
	}: WithElementRef<HTMLTableAttributes> & {
		/** Kept for old callers: a table is always on a card now, see below. */
		card?: boolean;
		more?: More;
		/** Rows per page at first; 25 without it. */
		perPage?: 10 | 25 | 50 | 100;
	} = $props();

	// A table is read on a card's surface, never on the paper: inside a card it takes the card's
	// edges and rhythm; anywhere else (a page, a panel) it frames itself as a card. And it always
	// shows its pager (Paged), even on one page.
	const inside = onCard();
</script>

<div
	data-slot="table-container"
	data-surface={inside ? undefined : 'card'}
	class={cn('relative w-full min-w-0 overflow-hidden', inside ? IN_CARD : 'table-card')}
>
	<Paged {more} {perPage}>
		<table
			bind:this={ref}
			data-slot="table"
			class={cn('w-full caption-bottom text-base', className)}
			{...restProps}
		>
			{@render children?.()}
		</table>
	</Paged>
</div>
