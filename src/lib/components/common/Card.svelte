<script lang="ts">
	import type { Snippet } from 'svelte';

	/**
	 * One concern of a page: a titled box holding what belongs together (the fields of one thing,
	 * one list, one choice). A page is a few of these, never a box inside a box. `danger` is the
	 * last one of a page: what cannot be undone.
	 */
	let {
		title,
		danger = false,
		flush = false,
		class: className = '',
		actions,
		children
	}: {
		title: string;
		danger?: boolean;
		/** The content brings its own rows that run edge to edge (a list). */
		flush?: boolean;
		class?: string;
		/** Beside the title: the one thing to do with what the card holds. */
		actions?: Snippet;
		children: Snippet;
	} = $props();

	const id = $props.id();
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
	<header class="flex min-h-12 items-center justify-between gap-3 border-b border-line px-5 py-2">
		<h2 id="{id}-title" class={['text-[15px] font-semibold', danger && 'text-danger-text']}>
			{title}
		</h2>
		{@render actions?.()}
	</header>
	<div class={flush ? '' : 'p-5'}>
		{@render children()}
	</div>
</section>
