<script lang="ts">
	import NavIcon from '#lib/components/app/NavIcon.svelte';
	import { useShell } from '#lib/features/shell/context.svelte.js';
	import { activeItem, type Place } from '#lib/features/shell/nav.js';
	import { page } from '$app/state';
	import { m } from '#lib/paraglide/messages.js';
	import { to } from '#lib/routes.js';
	import { theme } from '#lib/theme.svelte.js';
	import { cn } from '#lib/utils.js';
	import type { ResolvedPathname } from '$app/types';
	import LazyMenu from './LazyMenu.svelte';
	import {
		ACCOUNT_TRIGGER,
		CRUMB,
		ENVIRONMENT_TRIGGER,
		SWITCHER_TRIGGER,
		environmentContent,
		environmentLabel,
		initialsMark,
		named,
		switcherContent
	} from './triggers.svelte';

	/**
	 * The row above every page: the sidebar's toggle, the project and its environment (each a name
	 * and a switcher), then the theme, what needs you (a bell, with the count when there is any)
	 * and, where the sidebar is not shown, search and the account. Outside a project the names
	 * are in the sidebar, so only a phone repeats them here.
	 */
	let {
		nav,
		needs,
		needsHref,
		onpalette,
		onpaletteintent,
		onmenu,
		onmenuintent,
		ontogglesidebar
	}: {
		nav: Place | null;
		/** How many things wait for this person. Zero shows nothing: a calm header is grey. */
		needs: number;
		needsHref: ResolvedPathname | undefined;
		onpalette: () => void;
		onpaletteintent: () => void;
		onmenu: () => void;
		onmenuintent: () => void;
		/** Hides or shows the sidebar on a wide screen. */
		ontogglesidebar: () => void;
	} = $props();
	// Search and the account live in the sidebar's top and foot where it is shown.
	const narrowOnly = $derived(nav ? 'lg:hidden' : '');
	// The page you are on, after the place it belongs to ("Acme / Team").
	const here = $derived(activeItem(nav, page.url.pathname));

	const shell = useShell();
	const isMac = typeof navigator !== 'undefined' && /mac|iphone|ipad/i.test(navigator.platform);
	const ws = $derived(shell.workspace);
	const project = $derived(shell.project);
	const env = $derived(shell.environment);
	const CONTROL =
		'flex h-7 shrink-0 items-center rounded-md text-[13px] text-gray-11 outline-none hover:bg-gray-3 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring';
</script>

<header class="flex h-14 shrink-0 items-center gap-1 border-b border-line pr-3 pl-(--edge)">
	{#if nav}
		<button
			type="button"
			class={cn(CONTROL, '-ml-2 w-8 justify-center lg:hidden')}
			aria-label={m.nav_open_menu()}
			onclick={onmenu}
			onpointerenter={onmenuintent}
			onfocus={onmenuintent}
		>
			<NavIcon name="menu" class="size-4" />
		</button>
		<button
			type="button"
			class={cn(CONTROL, '-ml-2 hidden w-8 justify-center lg:flex')}
			aria-label={m.shell_sidebar_toggle()}
			data-tooltip={m.shell_sidebar_toggle()}
			onclick={ontogglesidebar}
		>
			<NavIcon name="panel-left" class="size-4" />
		</button>
		<span class="mx-1.5 hidden h-5 w-px bg-line lg:block" aria-hidden="true"></span>
	{/if}
	{#snippet current()}
		{#if here && here.href !== nav?.place?.href && here.href !== (ws ? to.workspace(ws.slug) : '')}
			<li class="flex min-w-0 items-center">
				<span class="px-0.5 text-gray-8" aria-hidden="true">/</span>
				<span class="truncate px-1.5 text-sm font-medium" aria-current="page">{here.label}</span>
			</li>
		{/if}
	{/snippet}
	<nav aria-label={m.nav_breadcrumb()} class="min-w-0">
		<ol class="flex min-w-0 items-center gap-1">
			{#if ws && project}
				<li class="hidden min-w-0 items-center sm:flex">
					<a href={to.workspace(ws.slug)} class={CRUMB}>
						<span class="truncate">{ws.name}</span>
					</a>
					<span class="px-0.5 text-gray-8" aria-hidden="true">/</span>
				</li>
				<li class="flex min-w-0 items-center">
					<a href={to.project(ws.slug, project.id)} class={CRUMB}>
						<span class="truncate">{project.name}</span>
					</a>
					<!-- A phone has no room for both switchers: projects are one tap away in the menu. -->
					<span class="hidden sm:contents">
						<LazyMenu
							load={() => import('./ProjectSwitcher.svelte')}
							label={named(m.switcher_project(), project.name)}
							class={SWITCHER_TRIGGER}
						>
							{@render switcherContent(undefined)}
						</LazyMenu>
					</span>
				</li>
				{#if env}
					{@const production = env.kind === 'production'}
					<li class="flex min-w-0 items-center">
						<LazyMenu
							load={() => import('./EnvironmentSwitcher.svelte')}
							label={environmentLabel(env.name, production)}
							class={ENVIRONMENT_TRIGGER}
						>
							{@render environmentContent(env.name, production)}
						</LazyMenu>
					</li>
				{/if}
			{:else if nav?.place}
				<li class="flex min-w-0 items-center">
					<a href={nav.place.href} class={CRUMB}>
						<span class="truncate">{nav.place.label}</span>
					</a>
				</li>
				{@render current()}
			{:else if ws}
				<li class="flex min-w-0 items-center">
					<a href={to.workspace(ws.slug)} class={CRUMB}>
						<span class="truncate">{ws.name}</span>
					</a>
				</li>
				{@render current()}
			{:else}
				<li class="flex min-w-0 items-center">
					<LazyMenu
						load={() => import('./WorkspaceSwitcher.svelte')}
						label={m.switcher_workspace()}
						class={SWITCHER_TRIGGER}
					>
						{@render switcherContent(m.switcher_workspace())}
					</LazyMenu>
				</li>
			{/if}
		</ol>
	</nav>
	<div class="ml-auto flex items-center gap-1 pl-2">
		<button
			type="button"
			class={cn(CONTROL, 'hidden gap-2 px-2 md:flex', narrowOnly)}
			onclick={onpalette}
			onpointerenter={onpaletteintent}
			onfocus={onpaletteintent}
		>
			{m.palette_search()}
			<kbd class="font-sans text-xs">{isMac ? '⌘K' : 'Ctrl K'}</kbd>
		</button>
		<button
			type="button"
			class={cn(CONTROL, 'w-8 justify-center md:hidden', narrowOnly)}
			aria-label={m.palette_search()}
			onclick={onpalette}
			onpointerenter={onpaletteintent}
			onfocus={onpaletteintent}
		>
			<NavIcon name="search" class="size-4" />
		</button>
		<button
			type="button"
			class={cn(CONTROL, 'w-8 justify-center')}
			aria-label={theme.resolved === 'dark' ? m.theme_to_light() : m.theme_to_dark()}
			data-tooltip={theme.resolved === 'dark' ? m.theme_to_light() : m.theme_to_dark()}
			onclick={() => theme.set(theme.resolved === 'dark' ? 'light' : 'dark')}
		>
			<NavIcon name={theme.resolved === 'dark' ? 'sun' : 'moon'} class="size-4" />
		</button>
		{#if needsHref}
			<a
				href={needsHref}
				class={cn(
					CONTROL,
					'relative justify-center gap-1.5 px-2',
					needs > 0 ? 'font-medium text-foreground' : 'w-8 px-0'
				)}
				aria-label={m.needs_count_label({ count: needs })}
				data-tooltip={m.needs_count_label({ count: needs })}
			>
				<NavIcon name="bell" class="size-4" />
				{#if needs > 0}
					<span class="dot text-amber" aria-hidden="true"></span>
					{needs > 99 ? '99+' : needs}
				{/if}
			</a>
		{/if}
		<span class={cn('contents', narrowOnly && 'lg:hidden')}>
			<LazyMenu
				load={() => import('./AccountMenu.svelte')}
				label={named(m.account_menu(), shell.account.name)}
				class={ACCOUNT_TRIGGER}
			>
				{@render initialsMark(shell.account.name)}
			</LazyMenu>
		</span>
	</div>
</header>
