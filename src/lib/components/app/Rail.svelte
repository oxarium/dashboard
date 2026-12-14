<script lang="ts">
	import { page } from '$app/state';
	import { isActive, type NavItem, type Rail } from '#lib/features/shell/nav.js';
	import { rail } from '#lib/features/shell/rail.svelte.js';
	import { m } from '#lib/paraglide/messages.js';
	import { cn } from '#lib/utils.js';
	import LazyMenu from './LazyMenu.svelte';
	import NavIcon from './NavIcon.svelte';

	/**
	 * The areas of where you are, as icons. It opens to show their names when the pointer or the
	 * keyboard is on it, stays open, or stays closed: the user's choice (the control at its foot).
	 * `pinned` is the rail inside the phone menu: always open, no control.
	 */
	let {
		nav,
		pending = 0,
		pinned = false,
		class: className = '',
		onnavigate
	}: {
		nav: Rail;
		pending?: number;
		pinned?: boolean;
		class?: string;
		onnavigate?: () => void;
	} = $props();

	const pathname = $derived(page.url.pathname);
	const mode = $derived(pinned ? 'pinned' : rail.mode);
</script>

{#snippet entry(item: NavItem)}
	{@const count = item.badge === 'approvals' ? pending : 0}
	{#if item.divider}<span class="mx-1 my-1.5 h-px shrink-0 bg-line" aria-hidden="true"></span>{/if}
	<a
		href={item.href}
		aria-current={isActive(pathname, item.href, item.exact) ? 'page' : undefined}
		aria-keyshortcuts={item.key ? `g ${item.key}` : undefined}
		data-tooltip={mode === 'collapsed' ? item.label : undefined}
		data-tooltip-side="right"
		onclick={onnavigate}
		class="group/link relative flex h-8 shrink-0 items-center gap-3 overflow-hidden rounded-md px-3 text-[13px] whitespace-nowrap text-gray-11 outline-none hover:bg-gray-3 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset aria-[current=page]:bg-gray-3 aria-[current=page]:font-medium aria-[current=page]:text-foreground"
	>
		<NavIcon name={item.icon} class="size-4 shrink-0" />
		<span class="truncate">{item.label}</span>
		{#if count > 0}
			<span
				class="absolute top-0.5 left-[22px] flex h-3.5 min-w-3.5 items-center justify-center rounded-full bg-warning-text px-1 text-[10px] leading-none font-semibold text-white tabular-nums dark:text-gray-1"
			>
				{count > 99 ? '99+' : count}<span class="sr-only">&nbsp;{m.approvals_pending_sr()}</span>
			</span>
		{/if}
		{#if item.key}
			<kbd
				class="ml-auto hidden font-mono text-[11px] text-gray-11 uppercase group-hover/link:block group-focus-visible/link:block"
				aria-hidden="true"
			>
				G {item.key}
			</kbd>
		{/if}
	</a>
{/snippet}

<div class={cn('rail', className)} data-mode={mode}>
	<div class="rail-panel flex flex-col p-2">
		<nav aria-label={nav.label} class="flex min-h-0 flex-1 flex-col gap-px">
			{#each nav.items as item (item.id)}
				{@render entry(item)}
			{/each}
			{#if nav.foot}
				<div class="mt-auto flex flex-col pt-2">{@render entry(nav.foot)}</div>
			{/if}
		</nav>
		{#if !pinned}
			<LazyMenu
				load={() => import('./RailControl.svelte')}
				label={m.rail_control()}
				class="mt-1 ml-1 flex size-8 shrink-0 items-center justify-center rounded-md text-gray-11 outline-none hover:bg-gray-3 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset aria-expanded:bg-gray-3 aria-expanded:text-foreground"
			>
				<NavIcon name="panel-left" class="size-4" />
			</LazyMenu>
		{/if}
	</div>
</div>
