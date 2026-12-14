<script lang="ts">
	import NavIcon from '#lib/components/app/NavIcon.svelte';
	import { useShell } from '#lib/features/shell/context.svelte.js';
	import type { Rail } from '#lib/features/shell/nav.js';
	import { m } from '#lib/paraglide/messages.js';
	import { to } from '#lib/routes.js';
	import { cn } from '#lib/utils.js';
	import ApprovalsButton from './ApprovalsButton.svelte';
	import LazyMenu from './LazyMenu.svelte';
	import Logo from './Logo.svelte';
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
	 * The breadcrumb is the navigation between levels: workspace / project / environment. Each
	 * name leads to its level, the control beside it switches to another one.
	 */
	let {
		nav,
		pending,
		onpalette,
		onpaletteintent,
		onmenu,
		onmenuintent
	}: {
		nav: Rail | null;
		pending: number;
		onpalette: () => void;
		onpaletteintent: () => void;
		onmenu: () => void;
		onmenuintent: () => void;
	} = $props();

	const shell = useShell();
	const isMac = typeof navigator !== 'undefined' && /mac|iphone|ipad/i.test(navigator.platform);
	const ws = $derived(shell.workspace);
	const project = $derived(shell.project);
	const env = $derived(shell.environment);
	const ICON_BUTTON =
		'flex size-8 shrink-0 items-center justify-center rounded-md text-gray-11 outline-none hover:bg-gray-3 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring';
</script>

{#snippet slash()}
	<span class="px-1 text-gray-8 select-none" aria-hidden="true">/</span>
{/snippet}

<header class="flex h-12 shrink-0 items-center gap-1 border-b border-line px-2 sm:px-3">
	{#if nav}
		<button
			type="button"
			class={cn(ICON_BUTTON, 'lg:hidden')}
			aria-label={m.nav_open_menu()}
			onclick={onmenu}
			onpointerenter={onmenuintent}
			onfocus={onmenuintent}
		>
			<NavIcon name="menu" class="size-4" />
		</button>
	{/if}
	<a
		href={to.home()}
		class="mx-1 hidden rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring sm:block lg:mr-2 lg:ml-1.5"
		aria-label={m.app_name()}
	>
		<Logo size={22} />
	</a>
	<nav aria-label={m.nav_breadcrumb()} class="min-w-0">
		<ol class="flex min-w-0 items-center">
			{#if nav?.place}
				<li class="flex min-w-0 items-center">
					<a href={nav.place.href} class={CRUMB}><span class="truncate">{nav.place.label}</span></a>
				</li>
			{:else}
				<!-- On a phone inside a project the project name is the useful crumb. -->
				<li class={cn('min-w-0 items-center', project ? 'hidden sm:flex' : 'flex')}>
					{#if ws}
						<a href={to.workspace(ws.slug)} class={CRUMB}>
							<span class="truncate">{ws.name}</span>
						</a>
					{/if}
					<LazyMenu
						load={() => import('./WorkspaceSwitcher.svelte')}
						label={named(m.switcher_workspace(), ws?.name)}
						class={SWITCHER_TRIGGER}
					>
						{@render switcherContent(ws ? undefined : m.switcher_workspace())}
					</LazyMenu>
				</li>
				{#if ws && project}
					<li class="flex min-w-0 items-center">
						<span class="hidden sm:inline">{@render slash()}</span>
						<a href={to.project(ws.slug, project.id)} class={CRUMB}>
							<span class="truncate">{project.name}</span>
						</a>
						<LazyMenu
							load={() => import('./ProjectSwitcher.svelte')}
							label={named(m.switcher_project(), project.name)}
							class={SWITCHER_TRIGGER}
						>
							{@render switcherContent(undefined)}
						</LazyMenu>
					</li>
					{#if env}
						{@const production = env.kind === 'production'}
						<li class="flex min-w-0 items-center">
							{@render slash()}
							<LazyMenu
								load={() => import('./EnvironmentSwitcher.svelte')}
								label={environmentLabel(env.name, production)}
								class={ENVIRONMENT_TRIGGER}
							>
								{@render environmentContent(env.name, production)}
							</LazyMenu>
						</li>
					{/if}
				{/if}
			{/if}
		</ol>
	</nav>
	<div class="ml-auto flex items-center gap-1 pl-2">
		<button
			type="button"
			class="hidden h-7 w-52 items-center gap-2 rounded-md border border-line bg-surface px-2 text-[13px] whitespace-nowrap text-gray-11 outline-none hover:border-line-strong hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring md:flex"
			onclick={onpalette}
			onpointerenter={onpaletteintent}
			onfocus={onpaletteintent}
		>
			<NavIcon name="search" class="size-3.5 shrink-0" />
			<span class="truncate">{m.palette_open()}</span>
			<kbd class="ml-auto shrink-0 font-mono text-[11px]">{isMac ? '⌘K' : 'Ctrl K'}</kbd>
		</button>
		<button
			type="button"
			class={cn(ICON_BUTTON, 'md:hidden')}
			aria-label={m.palette_open()}
			onclick={onpalette}
			onpointerenter={onpaletteintent}
			onfocus={onpaletteintent}
		>
			<NavIcon name="search" class="size-4" />
		</button>
		{#if ws && shell.has('approvals') && shell.can('admin')}
			<ApprovalsButton {pending} />
		{/if}
		<LazyMenu
			load={() => import('./AccountMenu.svelte')}
			label={named(m.account_menu(), shell.account.name)}
			class={ACCOUNT_TRIGGER}
		>
			{@render initialsMark(shell.account.name)}
		</LazyMenu>
	</div>
</header>
