<script lang="ts">
	import Kbd from '#lib/components/common/Kbd.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { useShell } from '#lib/features/shell/context.svelte.js';
	import { m } from '#lib/paraglide/messages.js';
	import { to } from '#lib/routes.js';
	import { cn } from '#lib/utils.js';
	import MenuIcon from '@lucide/svelte/icons/menu';
	import SearchIcon from '@lucide/svelte/icons/search';
	import ApprovalsButton from './ApprovalsButton.svelte';
	import LazyMenu from './LazyMenu.svelte';
	import Logo from './Logo.svelte';
	import {
		ACCOUNT_TRIGGER,
		SWITCHER_TRIGGER,
		environmentContent,
		environmentTrigger,
		initials,
		switcherContent
	} from './triggers.svelte';

	let {
		pending,
		onpalette,
		onpaletteintent,
		onmenu,
		onmenuintent
	}: {
		pending: number;
		onpalette: () => void;
		onpaletteintent: () => void;
		onmenu: () => void;
		onmenuintent: () => void;
	} = $props();

	const shell = useShell();
	const isMac = typeof navigator !== 'undefined' && /mac|iphone|ipad/i.test(navigator.platform);
	const production = $derived(shell.environment?.kind === 'production');
</script>

<header
	class={cn(
		'relative flex h-12 shrink-0 items-center gap-1 border-b bg-chrome px-2 sm:px-3',
		production && 'border-b-warning-line'
	)}
>
	<Button
		variant="ghost"
		size="icon"
		class="md:hidden"
		aria-label={m.nav_open_menu()}
		onclick={onmenu}
		onpointerenter={onmenuintent}
		onfocus={onmenuintent}
	>
		<MenuIcon aria-hidden="true" />
	</Button>
	<a
		href={to.home()}
		class="mr-1 hidden rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring sm:block"
		aria-label={m.app_name()}
	>
		<Logo size={24} />
	</a>
	<nav aria-label={m.nav_breadcrumb()} class="min-w-0">
		<ol class="flex min-w-0 items-center gap-0.5">
			<li class="flex min-w-0 items-center">
				<LazyMenu
					load={() => import('./WorkspaceSwitcher.svelte')}
					label={m.switcher_workspace()}
					class={SWITCHER_TRIGGER}
				>
					{@render switcherContent(shell.workspace?.name ?? m.switcher_workspace(), false)}
				</LazyMenu>
			</li>
			{#if shell.workspace && shell.has('projects')}
				<li class="hidden min-w-0 items-center sm:flex">
					<span class="px-0.5 text-gray-8" aria-hidden="true">/</span>
					<LazyMenu
						load={() => import('./ProjectSwitcher.svelte')}
						label={m.switcher_project()}
						class={SWITCHER_TRIGGER}
					>
						{@render switcherContent(shell.project?.name ?? m.switcher_project(), !shell.project)}
					</LazyMenu>
				</li>
			{/if}
			{#if shell.project && shell.environments.length > 0}
				<li class="flex min-w-0 items-center">
					<span class="px-0.5 text-gray-8" aria-hidden="true">/</span>
					<LazyMenu
						load={() => import('./EnvironmentSwitcher.svelte')}
						label={m.switcher_environment()}
						class={environmentTrigger(production, !shell.environment)}
					>
						{@render environmentContent(
							shell.environment?.name ?? m.switcher_environment(),
							production
						)}
					</LazyMenu>
				</li>
			{/if}
		</ol>
	</nav>
	<div class="ml-auto flex items-center gap-1.5">
		<Button
			variant="outline"
			size="sm"
			class="hidden w-52 justify-start font-normal text-gray-11 lg:inline-flex"
			onclick={onpalette}
			onpointerenter={onpaletteintent}
			onfocus={onpaletteintent}
		>
			<SearchIcon aria-hidden="true" />
			<span>{m.palette_open()}</span>
			<span class="ml-auto flex gap-0.5"><Kbd>{isMac ? '⌘' : 'Ctrl'}</Kbd><Kbd>K</Kbd></span>
		</Button>
		<Button
			variant="ghost"
			size="icon"
			class="lg:hidden"
			aria-label={m.palette_open()}
			onclick={onpalette}
			onpointerenter={onpaletteintent}
			onfocus={onpaletteintent}
		>
			<SearchIcon aria-hidden="true" />
		</Button>
		{#if shell.workspace && shell.has('approvals') && shell.can('admin')}
			<ApprovalsButton {pending} />
		{/if}
		<LazyMenu
			load={() => import('./AccountMenu.svelte')}
			label={m.account_menu()}
			class={ACCOUNT_TRIGGER}
		>
			{initials(shell.account.name)}
		</LazyMenu>
	</div>
</header>
