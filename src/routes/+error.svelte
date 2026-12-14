<script lang="ts">
	import { page } from '$app/state';
	import { Button } from '#lib/components/ui/button/index.js';
	import { m } from '#lib/paraglide/messages.js';
	import { to } from '#lib/routes.js';

	/**
	 * A page that could not load. One line and one way forward: the home page for an address
	 * that leads nowhere (or to something deleted, or not yours), trying again for the rest.
	 */
	const way = $derived(page.error?.way);
	const nowhere = $derived(page.status === 404 || way === 'back' || way === 'ask');
	const line = $derived(
		way
			? (page.error?.message ?? m.error_page_title())
			: nowhere
				? m.error_page_not_found_title()
				: m.error_page_title()
	);
</script>

<svelte:head>
	<title>{nowhere ? m.error_page_not_found_title() : m.error_page_title()}</title>
</svelte:head>

<main class="grid min-h-[60dvh] place-items-center p-6">
	<div class="flex max-w-sm flex-col items-center gap-4 text-center">
		<h1 class="text-xl font-semibold text-balance">{line}</h1>
		{#if nowhere}
			{#if !way}<p class="text-muted-foreground">{m.error_page_not_found_body()}</p>{/if}
			<Button href={to.home()}>{m.action_go_home()}</Button>
		{:else}
			<Button onclick={() => window.location.reload()}>{m.action_retry()}</Button>
		{/if}
	</div>
</main>
