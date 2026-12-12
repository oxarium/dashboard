<script lang="ts">
	import NavIcon from '#lib/components/app/NavIcon.svelte';
	import Kbd from '#lib/components/common/Kbd.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { useShell } from '#lib/features/shell/context.svelte.js';
	import { m } from '#lib/paraglide/messages.js';
	import { to } from '#lib/routes.js';
	import { cn } from '#lib/utils.js';
	import ApprovalsButton from './ApprovalsButton.svelte';
	import LazyMenu from './LazyMenu.svelte';
	import Logo from './Logo.svelte';
	import {
		ACCOUNT_TRIGGER,
		SWITCHER_TRIGGER,
		environmentContent,
		environmentTrigger,
		initialsMark,
		environmentLabel,
		named,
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
	const inProject = $derived(Boolean(shell.project));
</script>

<header class="relative flex h-14 shrink-0 items-center gap-1 px-2 sm:px-3">
	<Button
		variant="ghost"
		size="icon"
		class="lg:hidden"
		aria-label={m.nav_open_menu()}
		onclick={onmenu}
		onpointerenter={onmenuintent}
		onfocus={onmenuintent}
	>
		<NavIcon name="menu" />
	</Button>
	<a
		href={to.home()}
		class="mr-1.5 ml-1 hidden rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-ring sm:block"
		aria-label={m.app_name()}
	>
		<Logo size={26} />
	</a>
	<nav aria-label={m.nav_breadcrumb()} class="min-w-0">
		<ol class="flex min-w-0 items-center">
			<!-- On a phone inside a project the project name is the useful crumb. -->
			<li class={cn('min-w-0 items-center', inProject ? 'hidden sm:flex' : 'flex')}>
				<LazyMenu
					load={() => import('./WorkspaceSwitcher.svelte')}
					label={named(m.switcher_workspace(), shell.workspace?.name)}
					class={SWITCHER_TRIGGER}
				>
					{@render switcherContent(shell.workspace?.name ?? m.switcher_workspace(), false)}
				</LazyMenu>
			</li>
			{#if shell.workspace && shell.has('projects')}
				<li class={cn('min-w-0 items-center', inProject ? 'flex' : 'hidden sm:flex')}>
					<span class="hidden px-0.5 text-gray-8 select-none sm:inline" aria-hidden="true">/</span>
					<LazyMenu
						load={() => import('./ProjectSwitcher.svelte')}
						label={named(m.switcher_project(), shell.project?.name)}
						class={SWITCHER_TRIGGER}
					>
						{@render switcherContent(shell.project?.name ?? m.switcher_project(), !shell.project)}
					</LazyMenu>
				</li>
			{/if}
			{#if shell.project && shell.environment}
				<li class="ml-1.5 flex min-w-0 items-center">
					<LazyMenu
						load={() => import('./EnvironmentSwitcher.svelte')}
						label={environmentLabel(shell.environment.name, production)}
						class={environmentTrigger(production)}
					>
						{@render environmentContent(shell.environment.name, production)}
					</LazyMenu>
				</li>
			{/if}
		</ol>
	</nav>
	<div class="ml-auto flex items-center gap-1.5 pl-2">
		<button
			type="button"
			class="hidden h-8 w-56 items-center gap-2 rounded-lg border border-line-strong bg-card/70 px-2.5 text-[13px] text-gray-11 shadow-[var(--well)] transition-[border-color,background-color] outline-none hover:border-gray-8 hover:bg-card focus-visible:ring-2 focus-visible:ring-ring md:flex"
			onclick={onpalette}
			onpointerenter={onpaletteintent}
			onfocus={onpaletteintent}
		>
			<NavIcon name="search" class="size-3.5 shrink-0" />
			<span>{m.palette_open()}</span>
			<span class="ml-auto flex gap-0.5"><Kbd>{isMac ? '⌘' : 'Ctrl'}</Kbd><Kbd>K</Kbd></span>
		</button>
		<Button
			variant="ghost"
			size="icon"
			class="md:hidden"
			aria-label={m.palette_open()}
			onclick={onpalette}
			onpointerenter={onpaletteintent}
			onfocus={onpaletteintent}
		>
			<NavIcon name="search" />
		</Button>
		{#if shell.workspace && shell.has('approvals') && shell.can('admin')}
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
