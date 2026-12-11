<script lang="ts">
	import { page } from '$app/state';
	import { Button } from '#lib/components/ui/button/index.js';
	import { m } from '#lib/paraglide/messages.js';
	import { to } from '#lib/routes.js';

	const notFound = $derived(page.status === 404);
</script>

<svelte:head>
	<title>{notFound ? m.error_page_not_found_title() : m.error_page_title()}</title>
</svelte:head>

<main class="grid min-h-[60dvh] place-items-center p-6">
	<div class="flex max-w-sm flex-col items-center gap-4 text-center">
		<p class="font-mono text-sm text-gray-11">{page.status}</p>
		<h1 class="text-xl font-semibold">
			{notFound ? m.error_page_not_found_title() : m.error_page_title()}
		</h1>
		<p class="text-muted-foreground">
			{notFound ? m.error_page_not_found_body() : m.error_page_body()}
		</p>
		<Button href={to.home()}>{m.action_go_home()}</Button>
	</div>
</main>
