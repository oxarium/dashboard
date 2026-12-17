<script lang="ts">
	import type { Snippet } from 'svelte';
	import { setOnCard } from './surface';

	/**
	 * One concern of a page: a titled box holding what belongs together (the fields of one thing,
	 * one list, one choice). A page is a few of these, never a box inside a box. `danger` is the
	 * last one of a page: what cannot be undone.
	 */
	let {
		title,
		count,
		note,
		danger = false,
		flush = false,
		class: className = '',
		actions,
		toolbar,
		children
	}: {
		title: string;
		/** How many the card lists, muted beside the title ("Needs you 3"). */
		count?: string;
		/** One muted line under the title: what the card's numbers cover ("Last 30 days"). */
		note?: string;
		danger?: boolean;
		/** The content brings its own rows that run edge to edge (a list). */
		flush?: boolean;
		class?: string;
		/** Beside the title: the one thing to do with what the card holds. */
		actions?: Snippet;
		/** Under the title: how the list is searched and narrowed, on the card, never above it. */
		toolbar?: Snippet;
		children: Snippet;
	} = $props();

	const id = $props.id();
	// Tables and lists inside know they are on the card's surface.
	setOnCard();
</script>

<section
	data-card
	aria-labelledby="{id}-title"
	class={[
		'rounded-lg border bg-sheet shadow-(--elev-sm)',
		danger ? 'border-red/50' : 'border-line',
		className
	]}
>
	<header
		class="flex min-h-12 flex-wrap items-center justify-between gap-x-3 gap-y-2 border-b border-line px-5 py-2"
	>
		<div class="grid min-w-0 gap-0.5 py-1">
			<h2 id="{id}-title" class={['text-[15px] font-semibold', danger && 'text-danger-text']}>
				{title}{#if count}<span class="ml-2 font-normal text-gray-11 tabular-nums">
						{count}
					</span>{/if}
			</h2>
			{#if note}<p class="text-[13px] text-gray-11">{note}</p>{/if}
		</div>
		{@render actions?.()}
	</header>
	{#if toolbar}
		<div
			class="flex flex-wrap items-center gap-2 border-b border-line px-5 py-3"
			data-slot="card-toolbar"
		>
			{@render toolbar()}
		</div>
	{/if}
	<div class={flush ? '' : 'p-5'}>
		{@render children()}
	</div>
</section>
