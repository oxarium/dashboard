<script lang="ts">
	import { page } from '$app/state';
	import { useShell } from '#lib/features/shell/context.svelte.js';
	import { isActive, serversEntry, workspaceNav } from '#lib/features/shell/nav.js';
	import { m } from '#lib/paraglide/messages.js';
	import { cn } from '#lib/utils.js';

	/** Icon rail. Labels slide in on hover or keyboard focus, like a drawer over the content. */
	let { pending = 0 }: { pending?: number } = $props();

	const shell = useShell();
	const items = $derived(workspaceNav(shell));
	const servers = $derived(serversEntry(shell));
	const link =
		'relative mx-1.5 flex h-8 shrink-0 items-center gap-3 rounded-md px-2 text-gray-11 outline-none hover:bg-gray-3 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring';
	const label =
		'truncate text-[13px] font-medium whitespace-nowrap opacity-0 transition-opacity group-focus-within/rail:opacity-100 group-hover/rail:opacity-100';
</script>

<div class="group/rail relative hidden w-12 shrink-0 md:block">
	<nav
		aria-label={m.nav_workspace_label()}
		class="absolute inset-y-0 left-0 z-30 flex w-12 flex-col gap-0.5 overflow-hidden border-r bg-chrome py-2 transition-[width] delay-0 duration-150 ease-out group-hover/rail:w-52 group-hover/rail:delay-200 focus-within:w-52 motion-reduce:transition-none"
	>
		{#each items as item (item.id)}
			{@const active = isActive(page.url.pathname, item.href, item.exact)}
			<a
				href={item.href}
				aria-current={active ? 'page' : undefined}
				class={cn(link, active && 'bg-gray-4 text-foreground')}
			>
				<item.icon class="size-[18px] shrink-0" aria-hidden="true" />
				<span class={label}>{item.label}</span>
				{#if item.badge === 'approvals' && pending > 0}
					<span
						class="absolute top-1 left-6 size-2 rounded-full bg-warning-text group-focus-within/rail:hidden group-hover/rail:hidden"
						aria-hidden="true"
					></span>
					<span
						class="ml-auto hidden h-5 min-w-5 items-center justify-center rounded-full bg-warning-subtle px-1.5 text-xs font-medium text-warning-text tabular-nums group-focus-within/rail:inline-flex group-hover/rail:inline-flex"
					>
						{pending}<span class="sr-only">&nbsp;{m.approvals_pending_sr()}</span>
					</span>
				{/if}
			</a>
		{/each}
		{#if servers}
			<a href={servers.href} class={cn(link, 'mt-auto')}>
				<servers.icon class="size-[18px] shrink-0" aria-hidden="true" />
				<span class={label}>{servers.label}</span>
			</a>
		{/if}
	</nav>
</div>
