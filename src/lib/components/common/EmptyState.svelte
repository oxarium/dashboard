<script lang="ts">
	import type { Component, Snippet } from 'svelte';

	/**
	 * Nothing here yet. Says what is missing in one line and offers the one thing to do about it.
	 * The icon names the kind of thing that will be here.
	 */
	let {
		title,
		note,
		icon: Icon,
		action
	}: {
		title: string;
		note?: string;
		icon?: Component<{ class?: string; 'aria-hidden'?: 'true' }>;
		action?: Snippet;
	} = $props();
</script>

<div class="flex flex-col items-center gap-3 hollow px-6 py-10 text-center">
	{#if Icon}
		<span
			class="mb-1 flex size-11 items-center justify-center card rounded-xl text-gray-11"
			aria-hidden="true"
		>
			<Icon class="size-5" aria-hidden="true" />
		</span>
	{/if}
	<div class="grid max-w-sm gap-1">
		<p class={Icon ? 'font-medium' : 'text-muted-foreground'}>{title}</p>
		{#if note}<p class="text-sm text-gray-11">{note}</p>{/if}
	</div>
	{@render action?.()}
</div>
