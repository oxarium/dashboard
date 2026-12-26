<script lang="ts">
	import ChevronLeftIcon from '@lucide/svelte/icons/chevron-left';
	import type { ResolvedPathname } from '$app/types';
	import type { Snippet } from 'svelte';

	/**
	 * The top of a page about one thing of a list: the way back to the list, its face, its name,
	 * how it is, and what to do with it. The list's own page has a `PageHeader`.
	 */
	let {
		title,
		back,
		mark,
		meta,
		actions
	}: {
		title: string;
		back: { href: ResolvedPathname; label: string };
		mark?: Snippet;
		meta?: Snippet;
		actions?: Snippet;
	} = $props();
</script>

<svelte:head><title>{title}</title></svelte:head>

<a
	href={back.href}
	class="mb-4 inline-flex items-center gap-1 rounded text-sm text-gray-11 outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
>
	<ChevronLeftIcon class="size-4" aria-hidden="true" />
	{back.label}
</a>
<header class="mb-8 flex flex-wrap items-center gap-4">
	{@render mark?.()}
	<div class="grid min-w-0 flex-[1_1_14rem] gap-1">
		<h1 class="min-w-0 text-xl font-semibold wrap-anywhere">{title}</h1>
		{#if meta}
			<div class="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-gray-11">
				{@render meta()}
			</div>
		{/if}
	</div>
	{#if actions}
		<div class="flex flex-wrap items-center gap-2">{@render actions()}</div>
	{/if}
</header>
