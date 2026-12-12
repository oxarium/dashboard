<script lang="ts">
	import { page } from '$app/state';
	import type { ResolvedPathname } from '$app/types';

	/**
	 * Sections of one screen as links (each has its own URL). The current one is a raised chip on a
	 * sunken track, the same language as the sidebar.
	 */
	export type Tab = { label: string; href: ResolvedPathname; count?: number | undefined };

	let { tabs, label, onintent }: { tabs: Tab[]; label: string; onintent?: (tab: Tab) => void } =
		$props();

	const pathname = $derived(page.url.pathname);
</script>

<nav aria-label={label} class="mb-6 max-w-full overflow-x-auto">
	<ul class="inline-flex gap-0.5 rounded-[11px] well p-[3px]">
		{#each tabs as tab (tab.href)}
			<li>
				<a
					href={tab.href}
					aria-current={pathname === tab.href ? 'page' : undefined}
					onpointerenter={() => onintent?.(tab)}
					onfocus={() => onintent?.(tab)}
					class="inline-flex h-7 items-center gap-1.5 rounded-lg border border-transparent px-3 text-[13px] whitespace-nowrap text-gray-11 transition-[color,background-color,box-shadow] duration-150 outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring aria-[current=page]:border-line aria-[current=page]:bg-card aria-[current=page]:font-medium aria-[current=page]:text-foreground aria-[current=page]:shadow-[var(--elev-xs),var(--edge)]"
				>
					{tab.label}
					{#if tab.count !== undefined}
						<span class="text-xs text-gray-11 tabular-nums">{tab.count}</span>
					{/if}
				</a>
			</li>
		{/each}
	</ul>
</nav>
