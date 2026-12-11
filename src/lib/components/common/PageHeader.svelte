<script lang="ts">
	import type { Snippet } from 'svelte';

	let { title, badge, actions }: { title: string; badge?: Snippet; actions?: Snippet } = $props();
</script>

<svelte:head>
	<title>{title}</title>
</svelte:head>

<header class="mb-5 flex min-h-8 flex-wrap items-center gap-x-3 gap-y-2">
	<h1 class="min-w-0 text-xl font-semibold tracking-tight wrap-anywhere">{title}</h1>
	{@render badge?.()}
	{#if actions}
		<div class="ml-auto flex items-center gap-2">{@render actions()}</div>
	{/if}
</header>
