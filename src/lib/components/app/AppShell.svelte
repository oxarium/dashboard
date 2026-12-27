<script lang="ts">
	import { connection } from '#lib/connection.svelte.js';
	import { patient } from '#lib/patient.js';
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import { onMfaSetupRequired } from '#lib/api/client.js';
	import RecentSignInDialog from './RecentSignInDialog.svelte';
	import { summaryQuery } from '#lib/features/workspace/api.js';
	import { useShell } from '#lib/features/shell/context.svelte.js';
	import { inArea, placeNav, shortcutTarget } from '#lib/features/shell/nav.js';
	import { pulse } from '#lib/features/shell/pulse.svelte.js';
	import { m } from '#lib/paraglide/messages.js';
	import { to } from '#lib/routes.js';
	import { createQuery } from '@tanstack/svelte-query';
	import type { Snippet } from 'svelte';
	import AppHeader from './AppHeader.svelte';
	import PageArt from './PageArt.svelte';
	import Sidebar from './Sidebar.svelte';

	let { children }: { children: Snippet } = $props();
	const shell = useShell();

	let paletteOpen = $state(false);
	let menuOpen = $state(false);

	// Rarely used, heavier pieces load on first use (or on intent: hover/focus of their trigger).
	const loadPalette = patient(() => import('./CommandPalette.svelte'));
	const loadMobileNav = patient(() => import('./MobileNav.svelte'));
	const loadToaster = patient(() => import('#lib/components/ui/sonner/sonner.svelte'));
	const loadTooltips = patient(() => import('#lib/components/common/TooltipLayer.svelte'));
	const loadMfaDialog = patient(() => import('./MfaSetupDialog.svelte'));
	// Asks three pillars for their numbers: only inside a project, and after the page itself.
	const loadMfaNotice = patient(() => import('./MfaNotice.svelte'));
	const loadPulse = patient(() => import('./ProjectPulse.svelte'));
	let paletteWanted = $state(false);
	let menuWanted = $state(false);
	let toasterWanted = $state(false);

	function openPalette() {
		paletteWanted = true;
		paletteOpen = true;
	}

	/** Hides or shows the sidebar on a wide screen; boot.js restores it before the first paint. */
	function toggleSidebar() {
		const root = document.documentElement;
		const closed = root.dataset.sidebar !== 'closed';
		if (closed) root.dataset.sidebar = 'closed';
		else delete root.dataset.sidebar;
		try {
			if (closed) localStorage.setItem('sidebar', 'closed');
			else localStorage.removeItem('sidebar');
		} catch {
			// Private mode: the choice lasts for this page only.
		}
	}

	/** Typing, or inside something that has its own keys: single letters are not shortcuts there. */
	const BUSY =
		'input, textarea, select, [contenteditable], [role="dialog"], [role="menu"], [role="listbox"], [role="textbox"]';
	// `G` then a letter goes to an area of the sidebar (the command palette shows the letters).
	let leaderAt = 0;

	function onkeydown(event: KeyboardEvent) {
		const key = event.key.toLowerCase();
		if (event.metaKey || event.ctrlKey) {
			if (key !== 'k') return;
			event.preventDefault();
			paletteWanted = true;
			paletteOpen = !paletteOpen;
			return;
		}
		if (event.altKey || (event.target instanceof Element && event.target.closest(BUSY))) return;
		const armed = event.timeStamp - leaderAt < 1500;
		leaderAt = !armed && key === 'g' ? event.timeStamp : 0;
		const target = armed ? shortcutTarget(nav, key) : undefined;
		if (target) {
			event.preventDefault();
			void goto(target);
		}
	}

	$effect(() => {
		// Toasts are only needed after the first action, and tooltips after the first hover or
		// focus: both mount once the page is idle.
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
		enabled: Boolean(shell.workspace)
	}));
	const pending = $derived(showApprovals ? (summary.data?.pending_approvals ?? 0) : 0);
	// Newer than the generated types: a server without alerts does not send it.
	const firing = $derived(
		(summary.data as { firing_alerts?: number } | undefined)?.firing_alerts ?? 0
	);
	const nav = $derived(placeNav(shell, page.url.pathname));
	const project = $derived(shell.workspace && shell.project ? shell.project : undefined);
	const today = $derived(project ? to.project(shell.workspace!.slug, project.id) : undefined);
	// What waits for this person: inside a project what its pulse found, else the
	// workspace's approvals.
	const needs = $derived(project ? (pulse.needs ?? 0) : pending);
	const needsHref = $derived(
		project ? today : shell.workspace ? to.approvals(shell.workspace.slug) : undefined
	);
	// On a phone the sidebar's first five lines are a bar under the page; the menu has them all.
	// The backups of a project's own disks are rarely looked at: they push nothing out of it.
	const bar = $derived(
		project
			? (nav?.items ?? []).filter((one) => project.app || one.id !== 'backups').slice(0, 5)
			: []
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
		// A different screen fades in; pages of the same screen do not move.
		if (route !== lastRoute) {
			lastRoute = route;
			if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches)
				content?.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 120, easing: 'ease-out' });
		}
	});
</script>

<a
	href="#main"
	class="fixed top-2 left-2 z-50 -translate-y-16 rounded-md bg-primary px-3 py-1.5 text-sm text-primary-foreground focus:translate-y-0"
>
	{m.skip_to_content()}
</a>
<div class="shell flex h-dvh paper-deep">
	{#if nav}
		<Sidebar
			{nav}
			{pending}
			{firing}
			onpalette={openPalette}
			onpaletteintent={() => void loadPalette()}
			class="shell-sidebar hidden w-56 shrink-0 lg:flex"
		/>
	{/if}
	<!-- The page: a panel of lighter paper beside the sidebar's deeper one. -->
	<div
		class="shell-body flex min-w-0 flex-1 flex-col paper lg:my-2 lg:overflow-hidden lg:rounded-2xl lg:border lg:border-line lg:shadow-(--elev-sm)"
	>
		<AppHeader
			ontogglesidebar={toggleSidebar}
			{nav}
			{needs}
			{needsHref}
			onpalette={openPalette}
			onpaletteintent={() => void loadPalette()}
			onmenu={() => {
				menuWanted = true;
				menuOpen = true;
			}}
			onmenuintent={() => void loadMobileNav()}
		/>
		{#if !connection.online}
			<p role="status" data-testid="offline" class="strip strip-warning">
				<span class="dot text-amber" aria-hidden="true"></span>
				{m.offline_line()}
			</p>
		{/if}
		{#if shell.mfaPending && !onSecurity}
			<!-- Only accounts that still have to set up two-step verification see (and load) this. -->
			{#await loadMfaNotice() then { default: MfaNotice }}
				<MfaNotice />
			{/await}
		{/if}
		{#if project}
			<!-- Draws nothing: keeps the header's count and the sidebar's broken dots current. -->
			{#await loadPulse() then { default: ProjectPulse }}
				{#key project.id}<ProjectPulse />{/key}
			{/await}
		{/if}
		<main
			id="main"
			bind:this={main}
			tabindex="-1"
			class="relative isolate flex min-h-0 min-w-0 flex-1 flex-col overflow-y-auto outline-none"
		>
			<div bind:this={content} class="page">
				{@render children()}
			</div>
			<PageArt />
		</main>
		{#if bar.length > 0}
			<nav
				aria-label={m.nav_project_label()}
				data-bottom-bar
				class="grid h-12 shrink-0 auto-cols-fr grid-flow-col border-t border-line px-2 lg:hidden"
			>
				{#each bar as item (item.id)}
					<a
						href={item.href}
						aria-current={inArea(item, page.url.pathname) ? 'page' : undefined}
						class="flex min-w-0 items-center justify-center rounded-md px-1 text-[13px] text-gray-11 outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset aria-[current=page]:font-semibold aria-[current=page]:text-foreground"
					>
						<span class="truncate">{item.label}</span>
					</a>
				{/each}
			</nav>
		{/if}
	</div>
</div>

{#if paletteWanted}
	{#await loadPalette() then { default: CommandPalette }}
		<CommandPalette bind:open={paletteOpen} />
	{/await}
{/if}
{#if menuWanted}
	{#await loadMobileNav() then { default: MobileNav }}
		{#if nav}<MobileNav bind:open={menuOpen} {nav} {pending} {firing} />{/if}
	{/await}
{/if}
{#if mfaWanted}
	{#await loadMfaDialog() then { default: MfaSetupDialog }}
		<MfaSetupDialog bind:open={mfaOpen} />
	{/await}
{/if}
<RecentSignInDialog />
{#if toasterWanted}
	{#await loadTooltips() then { default: TooltipLayer }}
		<TooltipLayer />
	{/await}
	{#await loadToaster() then { default: Toaster }}
		<!-- Above the phone's bottom bar, beside the panel, never on them (`--toast-bottom`,
		     `--toast-right`, layout.css). -->
		<Toaster
			position="bottom-right"
			offset={{ bottom: 'var(--toast-bottom, 24px)', right: 'var(--toast-right, 24px)' }}
			mobileOffset={{ bottom: 'var(--toast-bottom, 16px)' }}
		/>
	{/await}
{/if}

<svelte:window {onkeydown} />
