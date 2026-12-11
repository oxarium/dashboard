<script lang="ts">
	import { page } from '$app/state';
	import * as Sheet from '#lib/components/ui/sheet/index.js';
	import { useShell } from '#lib/features/shell/context.svelte.js';
	import { isActive, serversEntry, workspaceNav } from '#lib/features/shell/nav.js';
	import { m } from '#lib/paraglide/messages.js';
	import { cn } from '#lib/utils.js';
	import SectionPanel from './SectionPanel.svelte';

	let { open = $bindable(false), pending = 0 }: { open?: boolean; pending?: number } = $props();
	const shell = useShell();
	const items = $derived(workspaceNav(shell));
	const servers = $derived(serversEntry(shell));
</script>

<Sheet.Root bind:open>
	<Sheet.Content side="left" class="w-72 gap-0 overflow-y-auto p-0">
		<Sheet.Header class="border-b px-4 py-3">
			<Sheet.Title class="truncate text-sm">{shell.workspace?.name ?? m.app_name()}</Sheet.Title>
		</Sheet.Header>
		<nav aria-label={m.nav_workspace_label()} class="grid gap-0.5 p-2">
			{#each items as item (item.id)}
				{@const active = isActive(page.url.pathname, item.href, item.exact)}
				<a
					href={item.href}
					aria-current={active ? 'page' : undefined}
					onclick={() => (open = false)}
					class={cn(
						'flex h-9 items-center gap-3 rounded-md px-2.5 text-sm text-gray-11 hover:bg-gray-3 hover:text-foreground',
						active && 'bg-gray-4 font-medium text-foreground'
					)}
				>
					<item.icon class="size-4" aria-hidden="true" />
					{item.label}
					{#if item.badge === 'approvals' && pending > 0}
						<span
							class="ml-auto rounded-full bg-warning-subtle px-1.5 text-xs font-medium text-warning-text tabular-nums"
						>
							{pending}
						</span>
					{/if}
				</a>
			{/each}
			{#if servers}
				<a
					href={servers.href}
					aria-current={isActive(page.url.pathname, servers.href) ? 'page' : undefined}
					onclick={() => (open = false)}
					class="flex h-9 items-center gap-3 rounded-md px-2.5 text-sm text-gray-11 hover:bg-gray-3 hover:text-foreground aria-[current=page]:bg-gray-4 aria-[current=page]:font-medium aria-[current=page]:text-foreground"
				>
					<servers.icon class="size-4" aria-hidden="true" />
					{servers.label}
				</a>
			{/if}
		</nav>
		<SectionPanel class="w-full border-t border-r-0" onnavigate={() => (open = false)} />
	</Sheet.Content>
</Sheet.Root>
