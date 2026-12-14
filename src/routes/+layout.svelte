<script lang="ts">
	import { beforeNavigate, preloadData, refreshAll } from '$app/navigation';
	import { updated } from '$app/state';
	import { queryClient } from '#lib/api/query-client.js';
	import { errorMessage } from '#lib/api/errors.js';
	import AuthFrame from '#lib/components/common/AuthFrame.svelte';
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

	// SvelteKit preloads the page of a link the pointer rests on or a finger touches (app.html).
	// The keyboard gets the same for the link that takes the focus.
	function onfocusin(event: FocusEvent) {
		const link = event.target instanceof Element ? event.target.closest('a[href]') : null;
		if (!(link instanceof HTMLAnchorElement) || link.origin !== location.origin) return;
		if (link.target || link.hasAttribute('download') || link.relList.contains('external')) return;
		if (link.closest('[data-sveltekit-reload], [data-sveltekit-preload-data="off"]')) return;
		if (link.pathname === location.pathname) return;
		// An address that is not a page of the app is not an error here.
		preloadData(link.pathname + link.search).catch(() => {});
	}

	let retrying = $state(false);
	async function retry() {
		retrying = true;
		await queryClient.resetQueries({ queryKey: ['meta'] });
		await refreshAll();
		retrying = false;
	}
</script>

<svelte:document {onfocusin} />

<svelte:head>
	<title>{m.app_name()}</title>
</svelte:head>

<QueryClientProvider client={queryClient}>
	{#if data.apiError}
		<AuthFrame title={m.api_unreachable_title()} alive={false}>
			<p class="mb-5 text-gray-11">{errorMessage(data.apiError)}</p>
			<Button onclick={retry} disabled={retrying}>
				{retrying ? m.state_working() : m.action_retry()}
			</Button>
		</AuthFrame>
	{:else}
		{@render children()}
	{/if}
</QueryClientProvider>
