<script lang="ts">
	import { page } from '$app/state';
	import { onMfaSetupRequired } from '#lib/api/client.js';
	import { summaryQuery } from '#lib/features/workspace/api.js';
	import { useShell } from '#lib/features/shell/context.svelte.js';
	import { isActive } from '#lib/features/shell/nav.js';
	import { m } from '#lib/paraglide/messages.js';
	import { to, withQuery } from '#lib/routes.js';
	import TooltipLayer from '#lib/components/common/TooltipLayer.svelte';
	import ShieldAlertIcon from '@lucide/svelte/icons/shield-alert';
	import { createQuery } from '@tanstack/svelte-query';
	import type { Snippet } from 'svelte';
	import AppHeader from './AppHeader.svelte';
	import NavRail from './NavRail.svelte';
	import SectionPanel from './SectionPanel.svelte';

	let { children }: { children: Snippet } = $props();
	const shell = useShell();

	let paletteOpen = $state(false);
	let menuOpen = $state(false);

	// Rarely used, heavier pieces load on first use (or on intent: hover/focus of their trigger).
	const loadPalette = () => import('./CommandPalette.svelte');
	const loadMobileNav = () => import('./MobileNav.svelte');
	const loadToaster = () => import('#lib/components/ui/sonner/sonner.svelte');
	const loadMfaDialog = () => import('./MfaSetupDialog.svelte');
	let paletteWanted = $state(false);
	let menuWanted = $state(false);
	let toasterWanted = $state(false);

	function openPalette() {
		paletteWanted = true;
		paletteOpen = true;
	}

	function onkeydown(event: KeyboardEvent) {
		if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
			event.preventDefault();
			paletteWanted = true;
			paletteOpen = !paletteOpen;
		}
	}

	$effect(() => {
		// Toasts are only needed after the first action; mount the toaster once the page is idle.
		const ready = () => (toasterWanted = true);
		if ('requestIdleCallback' in window) window.requestIdleCallback(ready);
		else setTimeout(ready, 200);
	});

	// Polled every 30 s and on window focus (see summaryQuery); feeds the approvals badge.
	const showApprovals = $derived(
		Boolean(shell.workspace) && shell.has('approvals') && shell.can('admin')
	);
	const summary = createQuery(() => ({
		...summaryQuery(shell.workspace?.id ?? ''),
		enabled: showApprovals
	}));
	const pending = $derived(showApprovals ? (summary.data?.pending_approvals ?? 0) : 0);
	const hasPanel = $derived(
		Boolean(shell.project) ||
			page.url.pathname.startsWith(to.account()) ||
			(shell.operator && isActive(page.url.pathname, to.servers()))
	);

	// Two-step verification required (WS-04): a short notice while browsing, and the setup right
	// on top of the page when a change was refused, so nothing typed is lost.
	const onSecurity = $derived(page.url.pathname === to.security());
	let mfaWanted = $state(false);
	let mfaOpen = $state(false);
	$effect(() => {
		onMfaSetupRequired(() => {
			if (page.url.pathname === to.security()) return;
			mfaWanted = true;
			mfaOpen = true;
		});
		return () => onMfaSetupRequired(undefined);
	});

	let main = $state<HTMLElement | null>(null);
	// Move focus to the content after client-side navigation so screen readers announce it.
	let lastPath = page.url.pathname;
	$effect(() => {
		const path = page.url.pathname;
		if (path !== lastPath) {
			lastPath = path;
			main?.focus({ preventScroll: true });
			main?.scrollTo({ top: 0 });
		}
	});
</script>

<a
	href="#main"
	class="fixed top-2 left-2 z-50 -translate-y-16 rounded-md bg-primary px-3 py-1.5 text-sm text-primary-foreground focus:translate-y-0"
>
	{m.skip_to_content()}
</a>
<div class="flex h-dvh flex-col">
	<AppHeader
		{pending}
		onpalette={openPalette}
		onpaletteintent={() => void loadPalette()}
		onmenu={() => {
			menuWanted = true;
			menuOpen = true;
		}}
		onmenuintent={() => void loadMobileNav()}
	/>
	{#if shell.mfaPending && !onSecurity}
		<p
			role="status"
			class="flex shrink-0 flex-wrap items-center gap-x-2 gap-y-1 border-b border-warning-line bg-warning-subtle px-4 py-2 text-sm text-warning-text"
		>
			<ShieldAlertIcon class="size-4 shrink-0" aria-hidden="true" />
			<span>{m.mfa_required_notice()}</span>
			<a
				href={withQuery(to.security(), { next: page.url.pathname + page.url.search })}
				class="font-medium underline underline-offset-2 hover:no-underline"
			>
				{m.mfa_required_action()}
			</a>
		</p>
	{/if}
	<div class="flex min-h-0 flex-1">
		{#if shell.workspace}
			<NavRail {pending} />
		{/if}
		{#if hasPanel}
			<SectionPanel class="hidden lg:flex" />
		{/if}
		<main
			id="main"
			bind:this={main}
			tabindex="-1"
			class="min-w-0 flex-1 overflow-y-auto bg-background outline-none"
		>
			<div class="mx-auto w-full max-w-5xl px-4 py-6 sm:px-6 lg:px-8">
				{@render children()}
			</div>
		</main>
	</div>
</div>

{#if paletteWanted}
	{#await loadPalette() then { default: CommandPalette }}
		<CommandPalette bind:open={paletteOpen} />
	{/await}
{/if}
{#if menuWanted}
	{#await loadMobileNav() then { default: MobileNav }}
		<MobileNav bind:open={menuOpen} {pending} />
	{/await}
{/if}
{#if mfaWanted}
	{#await loadMfaDialog() then { default: MfaSetupDialog }}
		<MfaSetupDialog bind:open={mfaOpen} />
	{/await}
{/if}
<TooltipLayer />
{#if toasterWanted}
	{#await loadToaster() then { default: Toaster }}
		<Toaster position="bottom-right" />
	{/await}
{/if}

<svelte:window {onkeydown} />
