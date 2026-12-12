<script lang="ts">
	import NavIcon from '#lib/components/app/NavIcon.svelte';
	import { page } from '$app/state';
	import { onMfaSetupRequired } from '#lib/api/client.js';
	import { summaryQuery } from '#lib/features/workspace/api.js';
	import { useShell } from '#lib/features/shell/context.svelte.js';
	import { m } from '#lib/paraglide/messages.js';
	import { to, withQuery } from '#lib/routes.js';
	import TooltipLayer from '#lib/components/common/TooltipLayer.svelte';
	import { createQuery } from '@tanstack/svelte-query';
	import type { Snippet } from 'svelte';
	import AppHeader from './AppHeader.svelte';
	import Sidebar from './Sidebar.svelte';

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
	const hasSidebar = $derived(
		Boolean(shell.workspace) ||
			page.url.pathname.startsWith(to.account()) ||
			(shell.operator && page.url.pathname.startsWith(to.servers()))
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
	let content = $state<HTMLElement | null>(null);
	// Move focus to the content after client-side navigation so screen readers announce it.
	let lastPath = page.url.pathname;
	let lastRoute = page.route.id;
	$effect(() => {
		const path = page.url.pathname;
		const route = page.route.id;
		if (path !== lastPath) {
			lastPath = path;
			main?.focus({ preventScroll: true });
			main?.scrollTo({ top: 0 });
		}
		// A different screen arrives with a short rise; tabs of the same screen do not move.
		if (route !== lastRoute) {
			lastRoute = route;
			if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
				content?.animate(
					[
						{ opacity: 0, transform: 'translateY(6px)' },
						{ opacity: 1, transform: 'none' }
					],
					{ duration: 220, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)' }
				);
			}
		}
	});
</script>

<a
	href="#main"
	class="fixed top-2 left-2 z-50 -translate-y-16 rounded-md bg-primary px-3 py-1.5 text-sm text-primary-foreground focus:translate-y-0"
>
	{m.skip_to_content()}
</a>
<div class="relative isolate flex h-dvh flex-col bg-canvas">
	<!-- A trace of the accent behind the top-left corner: the chrome is a lit surface, not a flat fill. -->
	<div
		class="pointer-events-none absolute inset-x-0 top-0 -z-10 h-72 bg-[radial-gradient(48rem_18rem_at_8%_-20%,var(--glow),transparent_70%)]"
		aria-hidden="true"
	></div>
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
			class="mx-3 mb-2 flex shrink-0 flex-wrap items-center gap-x-2 gap-y-1 rounded-xl border border-warning-line bg-warning-subtle px-3.5 py-2 text-sm text-warning-text shadow-xs"
		>
			<NavIcon name="shield-exclamation-point" class="size-4 shrink-0" />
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
		{#if hasSidebar}
			<Sidebar {pending} class="hidden lg:flex" />
		{/if}
		<!-- The page is a sheet lying on the chrome: one step up, lit from above. -->
		<main
			id="main"
			bind:this={main}
			tabindex="-1"
			class={[
				'min-w-0 flex-1 overflow-y-auto border-t border-line bg-surface shadow-[var(--elev-sm)] outline-none',
				hasSidebar && 'lg:rounded-tl-2xl lg:border-l'
			]}
		>
			<div bind:this={content} class="mx-auto w-full max-w-5xl px-4 py-7 sm:px-6 lg:px-10 lg:py-9">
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
