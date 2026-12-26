<script lang="ts">
	import { page } from '$app/state';
	import { useShell } from '#lib/features/shell/context.svelte.js';
	import { activeItem, activePage, placeNav } from '#lib/features/shell/nav.js';
	import { navCounts } from '#lib/features/shell/nav-counts.svelte.js';
	import ChevronLeftIcon from '@lucide/svelte/icons/chevron-left';
	import type { Snippet } from 'svelte';

	/**
	 * The top of a page: its name set large, at most one plain sentence under it (`lead`), a
	 * state, a few quiet facts, and the page's action on the right. In an area with sections the
	 * name is the area's, and its sections follow as tabs in a row that stays on screen (links:
	 * each has its own address). `title` is always the document's title. `back` is the list this
	 * page is one item of. `mark` stands before the name of something that has a face of its own.
	 */
	let {
		title,
		lead,
		back,
		mark,
		badge,
		actions,
		meta
	}: {
		title: string;
		lead?: string;
		back?: { href: string; label: string };
		mark?: Snippet;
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

	/** On a phone the row is wider than the screen: the section that is open stands in it, whole. */
	function showCurrent(row: HTMLElement) {
		const tab = current && row.querySelector('[aria-current]');
		if (!tab) return;
		const [seen, own] = [row.getBoundingClientRect(), tab.getBoundingClientRect()];
		if (own.right > seen.right) row.scrollLeft += own.right - seen.right;
		else if (own.left < seen.left) row.scrollLeft -= seen.left - own.left;
	}
</script>

<svelte:head>
	<title>{title}</title>
</svelte:head>

<header class="headline">
	{#if back}
		<a
			href={back.href}
			class="-ml-1 inline-flex h-9 items-center gap-1 justify-self-start rounded-sm text-sm text-gray-11 outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
		>
			<ChevronLeftIcon class="size-4" aria-hidden="true" />
			{back.label}
		</a>
	{/if}
	<div class={['flex flex-wrap gap-x-6 gap-y-3', mark ? 'items-center' : 'items-end']}>
		{@render mark?.()}
		<div class={['grid min-w-0 flex-1 gap-2', mark ? 'basis-60' : 'basis-72']}>
			<div class="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
				<h1 class="page-title wrap-anywhere">
					{#if area && tabs && own}
						<a
							href={area.href}
							aria-current={current ? undefined : 'page'}
							class="rounded-sm outline-none hover:underline hover:decoration-1 hover:underline-offset-6 focus-visible:ring-2 focus-visible:ring-ring"
						>
							{area.label}
						</a>
					{:else if area && tabs}
						{area.label}
					{:else}
						{title}
					{/if}
				</h1>
				{@render badge?.()}
			</div>
			{#if lead}
				<p class="max-w-prose text-[15px] leading-6 text-gray-11">{lead}</p>
			{/if}
			{#if meta}
				<div class="flex min-w-0 flex-wrap items-center gap-x-3 text-[13px] text-gray-11">
					{@render meta()}
				</div>
			{/if}
		</div>
		{#if actions}
			<div class="flex min-h-10 flex-wrap items-center gap-2">{@render actions()}</div>
		{/if}
	</div>
</header>
{#if area && tabs}
	<div class="bar">
		<nav
			aria-label={area.pagesLabel ?? area.label}
			class="min-w-0 [scrollbar-width:none] overflow-x-auto max-sm:flex-1"
			{@attach showCurrent}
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
	</div>
{/if}
{#if below}
	<h2 class="mb-4 text-lg font-semibold wrap-anywhere">{title}</h2>
{/if}
