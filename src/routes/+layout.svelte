<script lang="ts">
	import { beforeNavigate, refreshAll } from '$app/navigation';
	import { updated } from '$app/state';
	import { queryClient } from '#lib/api/query-client.js';
	import { errorMessage } from '#lib/api/errors.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { installSessionGuard } from '#lib/features/auth/session.js';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import { m } from '#lib/paraglide/messages.js';
	import { theme } from '#lib/theme.svelte.js';
	import { QueryClientProvider } from '@tanstack/svelte-query';
	import './layout.css';
	import type { LayoutProps } from './$types';

	let { children, data }: LayoutProps = $props();

	installSessionGuard();

	$effect(() => theme.init());
	$effect(() => theme.apply());
	$effect(() => {
		document.documentElement.lang = getLocale();
	});

	// A new version was deployed: make the next navigation a full page load.
	beforeNavigate(({ willUnload, to }) => {
		if (updated.current && !willUnload && to?.url) location.href = to.url.href;
	});

	let retrying = $state(false);
	async function retry() {
		retrying = true;
		await queryClient.resetQueries({ queryKey: ['meta'] });
		await refreshAll();
		retrying = false;
	}
</script>

<svelte:head>
	<title>{m.app_name()}</title>
</svelte:head>

<QueryClientProvider client={queryClient}>
	{#if data.apiError}
		<main class="grid min-h-dvh place-items-center p-6">
			<div class="flex max-w-sm flex-col items-center gap-4 text-center">
				<h1 class="text-xl font-semibold">{m.api_unreachable_title()}</h1>
				<p class="text-muted-foreground">{errorMessage(data.apiError)}</p>
				<Button onclick={retry} disabled={retrying}>
					{retrying ? m.state_working() : m.action_retry()}
				</Button>
			</div>
		</main>
	{:else}
		{@render children()}
	{/if}
</QueryClientProvider>
