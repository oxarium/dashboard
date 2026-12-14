<script lang="ts">
	import { page } from '$app/state';
	import { activePage, type NavItem } from '#lib/features/shell/nav.js';
	import { navCounts } from '#lib/features/shell/nav-counts.svelte.js';

	/**
	 * The pages of the current area. Beside the rail on a wide screen (`column`); on a narrow one
	 * the same links are one row above the page (`strip`).
	 */
	let { area, as }: { area: NavItem; as: 'column' | 'strip' } = $props();

	const current = $derived(activePage(area, page.url.pathname));
	const label = $derived(area.pagesLabel ?? area.label);
</script>

{#snippet count(id: string)}
	{#if navCounts[id]}
		<span class="ml-auto pl-2 font-mono text-[11px] text-gray-11 tabular-nums">
			{navCounts[id]}
		</span>
	{/if}
{/snippet}

{#if as === 'column'}
	<div class="hidden w-52 shrink-0 flex-col overflow-y-auto border-r border-line bg-canvas lg:flex">
		<p class="flex h-12 shrink-0 items-center border-b border-line px-4 text-sm font-medium">
			{area.label}
		</p>
		<nav aria-label={label} class="grid gap-4 p-2 pt-3">
			{#each area.pages ?? [] as group, i (i)}
				<div class="grid gap-px">
					{#if group.label}<p class="px-2 pb-1.5 eyebrow">{group.label}</p>{/if}
					{#each group.pages as item (item.id)}
						<a
							href={item.href}
							aria-current={item === current ? 'page' : undefined}
							class="flex h-7 items-center rounded-md px-2 text-[13px] text-gray-11 outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset aria-[current=page]:bg-gray-3 aria-[current=page]:font-medium aria-[current=page]:text-foreground"
						>
							<span class="truncate">{item.label}</span>
							{@render count(item.id)}
						</a>
					{/each}
				</div>
			{/each}
		</nav>
	</div>
{:else}
	<nav
		aria-label={label}
		class="flex h-10 shrink-0 items-stretch gap-4 overflow-x-auto border-b border-line px-4 sm:px-6 lg:hidden"
	>
		{#each area.pages ?? [] as group, i (i)}
			{#each group.pages as item (item.id)}
				<a
					href={item.href}
					aria-current={item === current ? 'page' : undefined}
					class="flex items-center border-b-2 border-transparent text-[13px] whitespace-nowrap text-gray-11 outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset aria-[current=page]:border-foreground aria-[current=page]:font-medium aria-[current=page]:text-foreground"
				>
					{item.label}
					{@render count(item.id)}
				</a>
			{/each}
		{/each}
	</nav>
{/if}
