<script lang="ts">
	import { page } from '$app/state';
	import { useShell } from '#lib/features/shell/context.svelte.js';
	import { activeItem, activePage, placeNav } from '#lib/features/shell/nav.js';
	import { navCounts } from '#lib/features/shell/nav-counts.svelte.js';
	import ChevronLeftIcon from '@lucide/svelte/icons/chevron-left';
	import type { Snippet } from 'svelte';

	/**
	 * The row on top of a page. In an area with sections it is the area's name and its sections
	 * as tabs (links: each has its own address); elsewhere it is the page's name. Then a state,
	 * a few quiet facts and the page's action. `title` is always the document's title. `back`
	 * is the list this page is one item of.
	 */
	let {
		title,
		back,
		badge,
		actions,
		meta
	}: {
		title: string;
		back?: { href: string; label: string };
		badge?: Snippet;
		actions?: Snippet;
		meta?: Snippet;
	} = $props();

	const shell = useShell();
	const pathname = $derived(page.url.pathname);
	const area = $derived(activeItem(placeNav(shell, pathname), pathname));
	const tabs = $derived(area?.pages);
	const current = $derived(area ? activePage(area, pathname) : undefined);
	/** The area has a page of its own besides its sections (a database's overview). */
	const own = $derived(Boolean(area && tabs && !tabs.some((tab) => tab.href === area.href)));
	/** A page under a section (one user, one import): it names itself under the row. */
	const below = $derived(Boolean(current && pathname !== current.href));
</script>

<svelte:head>
	<title>{title}</title>
</svelte:head>

<header class="bar">
	{#if back}
		<a
			href={back.href}
			class="-ml-1 inline-flex h-11 items-center gap-1 rounded-sm text-sm text-gray-11 outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
		>
			<ChevronLeftIcon class="size-4" aria-hidden="true" />
			{back.label}
		</a>
	{/if}
	{#if area && tabs}
		<h1 class={['flex h-11 items-center text-sm font-semibold', !own && 'max-sm:sr-only']}>
			{#if own}
				<a
					href={area.href}
					aria-current={current ? undefined : 'page'}
					class="tab font-semibold! text-foreground!"
				>
					{area.label}
				</a>
			{:else}
				{area.label}
			{/if}
		</h1>
		<nav
			aria-label={area.pagesLabel ?? area.label}
			class="min-w-0 [scrollbar-width:none] overflow-x-auto max-sm:flex-1 max-sm:basis-40"
		>
			<ul class="flex gap-5">
				{#each tabs as tab (tab.id)}
					<li>
						<a
							href={tab.href}
							class="tab"
							aria-current={tab.id === current?.id ? 'page' : undefined}
						>
							{tab.label}
							{#if navCounts[tab.id]}
								<span class="ml-1.5 text-xs font-medium text-warning-text">
									{navCounts[tab.id]}
								</span>
							{/if}
						</a>
					</li>
				{/each}
			</ul>
		</nav>
	{:else}
		<h1 class="flex min-h-11 min-w-0 items-center text-sm font-semibold wrap-anywhere">
			{title}
		</h1>
	{/if}
	{@render badge?.()}
	{#if meta}
		<div class="flex min-w-0 flex-wrap items-center gap-x-3 text-[13px] text-gray-11">
			{@render meta()}
		</div>
	{/if}
	{#if actions}
		<div class="ml-auto flex min-h-11 items-center gap-2">{@render actions()}</div>
	{/if}
</header>
{#if below}
	<h2 class="mb-4 text-lg font-semibold wrap-anywhere">{title}</h2>
{/if}
