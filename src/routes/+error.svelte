<script lang="ts">
	import { page } from '$app/state';
	import AuthFrame from '#lib/components/common/AuthFrame.svelte';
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

<AuthFrame title={line}>
	{#if nowhere}
		{#if !way}<p class="mb-6 text-gray-11">{m.error_page_not_found_body()}</p>{/if}
		<Button href={to.home()}>{m.action_go_home()}</Button>
	{:else}
		<Button onclick={() => window.location.reload()}>{m.action_retry()}</Button>
	{/if}
</AuthFrame>
