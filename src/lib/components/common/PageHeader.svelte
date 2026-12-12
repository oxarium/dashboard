<script lang="ts">
	import type { Snippet } from 'svelte';

	/** Page title, an optional state next to it, the page's actions, and one quiet line of facts. */
	let {
		title,
		badge,
		actions,
		meta
	}: { title: string; badge?: Snippet; actions?: Snippet; meta?: Snippet } = $props();
</script>

<svelte:head>
	<title>{title}</title>
</svelte:head>

<header class="mb-6 grid gap-1.5">
	<div class="flex min-h-9 flex-wrap items-center gap-x-3 gap-y-2">
		<h1 class="min-w-0 text-2xl font-semibold wrap-anywhere">{title}</h1>
		{@render badge?.()}
		{#if actions}
			<div class="ml-auto flex items-center gap-2">{@render actions()}</div>
		{/if}
	</div>
	{#if meta}
		<div class="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-gray-11">
			{@render meta()}
		</div>
	{/if}
</header>
