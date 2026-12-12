<script lang="ts">
	import { page } from '$app/state';
	import Monogram from '#lib/components/common/Monogram.svelte';
	import { useShell } from '#lib/features/shell/context.svelte.js';
	import {
		accountNav,
		isActive,
		projectNav,
		serversEntry,
		serversNav,
		workspaceNav,
		type NavItem,
		type PlainNavItem
	} from '#lib/features/shell/nav.js';
	import { m } from '#lib/paraglide/messages.js';
	import { to } from '#lib/routes.js';
	import { cn } from '#lib/utils.js';
	import NavIcon from './NavIcon.svelte';

	/**
	 * The one navigation column. It shows where you are: inside a project its sections (overview,
	 * the five pillars, configuration), otherwise the workspace, the servers area or the account.
	 * One level at a time, with a way back to the level above.
	 */
	let {
		pending = 0,
		class: className = '',
		onnavigate
	}: { pending?: number; class?: string; onnavigate?: () => void } = $props();

	const shell = useShell();
	const pathname = $derived(page.url.pathname);
	const ws = $derived(shell.workspace);
	const home = $derived(ws ? to.workspace(ws.slug) : to.home());
	const inServers = $derived(shell.operator && isActive(pathname, to.servers()));
	const inAccount = $derived(isActive(pathname, to.account()));
	const servers = $derived(serversEntry(shell));

	const link =
		'group/link relative flex h-8 items-center gap-2.5 rounded-lg border border-transparent px-2.5 text-[13px] text-gray-11 outline-none transition-[color,background-color,border-color,box-shadow] duration-150 hover:bg-gray-12/5 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring aria-[current=page]:border-line aria-[current=page]:bg-card aria-[current=page]:font-medium aria-[current=page]:text-foreground aria-[current=page]:shadow-[var(--elev-xs),var(--edge)]';
</script>

{#snippet back(label: string)}
	<a
		href={home}
		onclick={onnavigate}
		class="-ml-1 flex h-7 w-fit max-w-full items-center gap-1 rounded-md pr-2 pl-1 text-xs font-medium text-gray-11 outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
	>
		<NavIcon name="chevron-left" class="size-3.5 shrink-0" />
		<span class="truncate">{label}</span>
		<span class="sr-only">({m.nav_back_to_workspace({ name: label })})</span>
	</a>
{/snippet}

{#snippet entry(item: NavItem)}
	<a
		href={item.href}
		aria-current={isActive(pathname, item.href, item.exact) ? 'page' : undefined}
		onclick={onnavigate}
		class={cn(link, item.divider && 'mt-3')}
	>
		<NavIcon
			name={item.icon}
			class="size-4 shrink-0 text-gray-10 transition-colors group-hover/link:text-foreground group-aria-[current=page]/link:text-accent-text"
		/>
		<span class="truncate">{item.label}</span>
		{#if item.badge === 'approvals' && pending > 0}
			<span
				class="ml-auto inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-warning-subtle px-1.5 text-[11px] font-semibold text-warning-text tabular-nums ring-1 ring-warning-line"
			>
				{pending > 99 ? '99+' : pending}<span class="sr-only">
					&nbsp;{m.approvals_pending_sr()}
				</span>
			</span>
		{/if}
	</a>
{/snippet}

{#snippet plain(items: PlainNavItem[])}
	{#each items as item (item.id)}
		<a
			href={item.href}
			aria-current={isActive(pathname, item.href, item.exact) ? 'page' : undefined}
			onclick={onnavigate}
			class={link}
		>
			<span class="truncate">{item.label}</span>
		</a>
	{/each}
{/snippet}

<div class={cn('flex w-60 shrink-0 flex-col gap-3 overflow-y-auto px-3 pt-1 pb-3', className)}>
	{#if shell.project && ws}
		{@render back(ws.name)}
		<div class="flex items-center gap-2.5 px-1">
			<Monogram name={shell.project.name} seed={shell.project.id} />
			<p class="min-w-0 truncate text-sm font-semibold" title={shell.project.name}>
				{shell.project.name}
			</p>
		</div>
		<nav aria-label={m.nav_project_label()} class="grid gap-0.5">
			{#each projectNav(shell) as item (item.id)}
				{@render entry(item)}
			{/each}
		</nav>
	{:else if inServers}
		{#if ws}{@render back(ws.name)}{/if}
		<p class="px-2.5 text-sm font-semibold">{m.nav_servers()}</p>
		<nav aria-label={m.nav_servers_label()} class="grid gap-0.5">
			{@render plain(serversNav(shell))}
		</nav>
	{:else if inAccount}
		{#if ws}{@render back(ws.name)}{/if}
		<p class="px-2.5 text-sm font-semibold">{m.nav_account()}</p>
		<nav aria-label={m.nav_account_label()} class="grid gap-0.5">
			{@render plain(accountNav())}
		</nav>
	{:else if ws}
		<nav aria-label={m.nav_workspace_label()} class="flex min-h-0 flex-1 flex-col gap-0.5">
			{#each workspaceNav(shell) as item (item.id)}
				{@render entry(item)}
			{/each}
			{#if servers}
				<div class="mt-auto grid border-t border-line pt-3">
					{@render entry(servers)}
				</div>
			{/if}
		</nav>
	{/if}
</div>
