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
	import { CRUMB, SWITCHER_TRIGGER, named, switcherContent } from './triggers.svelte';

	/**
	 * The one list of where you can go from here, in words: inside a project Today, its pillars
	 * and its settings, otherwise the workspace, the servers area or the account. On top, the
	 * workspace and the way to another one.
	 */
	let {
		nav,
		pending = 0,
		firing = 0,
		class: className = '',
		onnavigate
	}: {
		nav: Place;
		pending?: number;
		/** Alerts that fire in the workspace. */
		firing?: number;
		class?: string;
		onnavigate?: () => void;
	} = $props();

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

	/** An icon's hue says what kind of place it is; the open place is blue like all selection. */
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
		class="group/item flex h-8 items-center gap-2.5 rounded-md px-2 text-foreground outline-none hover:bg-gray-3 focus-visible:ring-2 focus-visible:ring-ring aria-[current=page]:bg-accent-subtle aria-[current=page]:font-medium aria-[current=page]:text-accent-text"
	>
		<NavIcon
			name={item.icon}
			class={cn(
				'size-4 shrink-0 group-aria-[current=page]/item:text-accent-text',
				item.tone ? TONE[item.tone] : 'text-gray-11'
			)}
		/>
		<span class="truncate">{item.label}</span>
		{#if broken}
			<span class="dot text-red" aria-hidden="true"></span>
			<span class="sr-only">({m.vital_broken()})</span>
		{:else if item.badge === 'approvals' && pending > 0}
			<span class="ml-auto flex items-center gap-1.5 text-[13px] font-medium text-foreground">
				<span class="dot text-amber" aria-hidden="true"></span>
				{pending > 99 ? '99+' : pending}<span class="sr-only">
					&nbsp;{m.approvals_pending_sr()}
				</span>
			</span>
		{:else if item.badge === 'alerts' && firing > 0}
			<span class="ml-auto flex items-center gap-1.5 text-[13px] font-medium text-foreground">
				<span class="dot text-red" aria-hidden="true"></span>
				{firing > 99 ? '99+' : firing}<span class="sr-only">&nbsp;{m.alert_firing_sr()}</span>
			</span>
		{/if}
	</a>
{/snippet}

<div class={cn('flex min-h-0 flex-col', className)}>
	<div class="flex h-12 shrink-0 items-center gap-1 pr-2 pl-4">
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
	<nav aria-label={nav.label} class="flex min-h-0 flex-1 flex-col overflow-y-auto px-2 pt-2 pb-3">
		{#each groups as group, i (group.items[0]?.id)}
			<div
				role="group"
				aria-labelledby={group.title ? `nav-group-${i}` : undefined}
				class={cn('grid gap-px', i > 0 && 'mt-5')}
			>
				{#if group.title}
					<div id="nav-group-{i}" class="px-2 pb-1.5 text-xs font-medium text-gray-11">
						{group.title}
					</div>
				{/if}
				{#each group.items as item (item.id)}
					{@render entry(item)}
				{/each}
			</div>
		{/each}
		{#if nav.foot}
			<div class="mt-auto grid pt-4">{@render entry(nav.foot)}</div>
		{/if}
	</nav>
</div>
