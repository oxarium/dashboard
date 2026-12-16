<script lang="ts">
	import { page } from '$app/state';
	import { useShell } from '#lib/features/shell/context.svelte.js';
	import { inArea, type NavItem, type Place } from '#lib/features/shell/nav.js';
	import { pulse } from '#lib/features/shell/pulse.svelte.js';
	import { m } from '#lib/paraglide/messages.js';
	import { to } from '#lib/routes.js';
	import { cn } from '#lib/utils.js';
	import LazyMenu from './LazyMenu.svelte';
	import Logo from './Logo.svelte';
	import NavIcon from './NavIcon.svelte';
	import {
		ACCOUNT_CARD,
		CRUMB,
		SWITCHER_TRIGGER,
		accountCard,
		accountCardLabel,
		named,
		switcherContent
	} from './triggers.svelte';

	/**
	 * The one list of where you can go from here, in words: inside a project Today, its pillars
	 * and its settings, otherwise the workspace, the servers area or the account. On top, the
	 * workspace and the way to another one, and search; at the foot, whether anything is firing
	 * and the person, with their menu.
	 */
	let {
		nav,
		pending = 0,
		firing = 0,
		class: className = '',
		onnavigate,
		onpalette,
		onpaletteintent
	}: {
		nav: Place;
		pending?: number;
		/** Alerts that fire in the workspace. */
		firing?: number;
		class?: string;
		onnavigate?: () => void;
		/** Opens search (the command palette). Absent: no search field (the phone's sheet). */
		onpalette?: () => void;
		onpaletteintent?: () => void;
	} = $props();
	const isMac = typeof navigator !== 'undefined' && /mac|iphone|ipad/i.test(navigator.platform);

	const shell = useShell();
	const ws = $derived(shell.workspace);
	const pathname = $derived(page.url.pathname);

	/** The list as its groups: a new one starts at each item that names one. */
	const groups = $derived.by(() => {
		const list: { title: string; items: NavItem[] }[] = [];
		for (const item of nav.items) {
			if (item.group !== undefined || !list.length)
				list.push({ title: item.group ?? '', items: [] });
			list[list.length - 1]!.items.push(item);
		}
		return list;
	});

	/** An icon's hue says what kind of place it is; the open place is filled in the brand colour. */
	const TONE = {
		sea: 'text-id-sea',
		violet: 'text-id-violet',
		magenta: 'text-id-magenta'
	} as const;
</script>

{#snippet entry(item: NavItem)}
	{@const broken = pulse.broken.includes(item.id)}
	<a
		href={item.href}
		aria-current={inArea(item, pathname) ? 'page' : undefined}
		onclick={onnavigate}
		class="group/item flex h-9 items-center gap-2.5 rounded-lg px-2.5 text-foreground outline-none hover:bg-gray-3 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-paper-deep aria-[current=page]:bg-accent-9 aria-[current=page]:font-medium aria-[current=page]:text-primary-foreground aria-[current=page]:hover:bg-accent-10"
	>
		<NavIcon
			name={item.icon}
			class={cn(
				'size-4 shrink-0 group-aria-[current=page]/item:text-primary-foreground',
				item.tone ? TONE[item.tone] : 'text-gray-11'
			)}
		/>
		<span class="truncate">{item.label}</span>
		{#if item.fresh && !broken && !(item.badge === 'approvals' && pending > 0) && !(item.badge === 'alerts' && firing > 0)}
			<span
				class="ml-auto rounded-full bg-accent-9 px-1.5 py-px text-[11px] leading-4 font-semibold tracking-wide text-primary-foreground uppercase group-aria-[current=page]/item:bg-sheet group-aria-[current=page]/item:text-accent-text"
			>
				{m.nav_fresh()}
			</span>
		{/if}
		{#if broken}
			<span class="dot text-red ring-2 ring-sheet" aria-hidden="true"></span>
			<span class="sr-only">({m.vital_broken()})</span>
		{:else if item.badge === 'approvals' && pending > 0}
			<span
				class="ml-auto flex items-center gap-1.5 text-[13px] font-medium text-foreground group-aria-[current=page]/item:text-primary-foreground"
			>
				<span class="dot text-amber ring-2 ring-sheet" aria-hidden="true"></span>
				{pending > 99 ? '99+' : pending}<span class="sr-only">
					&nbsp;{m.approvals_pending_sr()}
				</span>
			</span>
		{:else if item.badge === 'alerts' && firing > 0}
			<span
				class="ml-auto flex items-center gap-1.5 text-[13px] font-medium text-foreground group-aria-[current=page]/item:text-primary-foreground"
			>
				<span class="dot text-red ring-2 ring-sheet" aria-hidden="true"></span>
				{firing > 99 ? '99+' : firing}<span class="sr-only">&nbsp;{m.alert_firing_sr()}</span>
			</span>
		{/if}
	</a>
{/snippet}

<div class={cn('flex min-h-0 flex-col', className)}>
	<div class="flex h-14 shrink-0 items-center gap-1 pr-2 pl-4">
		<a
			href={to.home()}
			onclick={onnavigate}
			class="mr-1 rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring"
		>
			<Logo />
		</a>
		{#if nav.place}
			<a href={nav.place.href} onclick={onnavigate} class={CRUMB}>
				<span class="truncate">{nav.place.label}</span>
			</a>
		{:else}
			{#if ws}
				<a href={to.workspace(ws.slug)} onclick={onnavigate} class={CRUMB}>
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
		{/if}
	</div>
	{#if onpalette}
		<div class="shrink-0 px-3 pt-1 pb-2">
			<button
				type="button"
				class="flex h-9 w-full items-center gap-2 rounded-lg border border-line bg-sheet/70 px-2.5 text-sm text-gray-11 shadow-(--elev-xs) transition-colors outline-none hover:border-line-strong hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
				onclick={onpalette}
				onpointerenter={onpaletteintent}
				onfocus={onpaletteintent}
			>
				<NavIcon name="search" class="size-4 shrink-0" />
				<span class="flex-1 text-left">{m.palette_search()}</span>
				<kbd class="font-sans text-xs">{isMac ? '⌘K' : 'Ctrl K'}</kbd>
			</button>
		</div>
	{/if}
	<nav aria-label={nav.label} class="flex min-h-0 flex-1 flex-col overflow-y-auto px-3 pt-2 pb-3">
		{#each groups as group, i (group.items[0]?.id)}
			<div
				role="group"
				aria-labelledby={group.title ? `nav-group-${i}` : undefined}
				class={cn('grid gap-0.5', i > 0 && 'mt-5')}
			>
				{#if group.title}
					<div
						id="nav-group-{i}"
						class="px-2.5 pb-1.5 text-[11px] leading-4 font-semibold tracking-[0.08em] text-gray-11 uppercase"
					>
						{group.title}
					</div>
				{/if}
				{#each group.items as item (item.id)}
					{@render entry(item)}
				{/each}
			</div>
		{/each}
	</nav>
	<!-- A hairline keeps a long, scrolled list from running into the account card. -->
	<div class="grid shrink-0 gap-1 border-t border-line px-3 pt-2 pb-3">
		{#if ws && shell.has('alerts')}
			<a
				href={to.alerts(ws.slug)}
				onclick={onnavigate}
				data-testid="sidebar-status"
				class="flex h-8 items-center gap-2 rounded-lg px-2.5 text-[13px] text-gray-11 outline-none hover:bg-gray-3 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
			>
				<span class={cn('dot', firing > 0 ? 'text-red' : 'text-moss')} aria-hidden="true"></span>
				{firing > 0 ? m.sidebar_status_firing({ count: firing }) : m.sidebar_status_calm()}
			</a>
		{:else if shell.operator && nav.place && !nav.items.some((item) => item.href === to.serversStatus())}
			<a
				href={to.serversStatus()}
				onclick={onnavigate}
				class="flex h-8 items-center gap-2 rounded-lg px-2.5 text-[13px] text-gray-11 outline-none hover:bg-gray-3 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
			>
				<NavIcon name="activity" class="size-3.5 shrink-0" />
				{m.sidebar_status_page()}
			</a>
		{/if}
		<LazyMenu
			load={() => import('./AccountMenu.svelte')}
			label={accountCardLabel(m.account_menu(), shell.account.name, shell.account.email)}
			class={ACCOUNT_CARD}
			card
		>
			{@render accountCard(shell.account.name, shell.account.email)}
		</LazyMenu>
	</div>
</div>
