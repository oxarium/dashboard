<script lang="ts">
	import { page } from '$app/state';
	import { useShell } from '#lib/features/shell/context.svelte.js';
	import { isActive, serversNav } from '#lib/features/shell/nav.js';
	import { m } from '#lib/paraglide/messages.js';
	import { to } from '#lib/routes.js';
	import { cn } from '#lib/utils.js';

	/** Second navigation level: the sections of the current project, the account or the servers. */
	let { class: className = '', onnavigate }: { class?: string; onnavigate?: () => void } = $props();

	const shell = useShell();
	const pathname = $derived(page.url.pathname);

	const link =
		'flex h-8 items-center gap-2 rounded-md px-2 text-[13px] text-gray-11 outline-none hover:bg-gray-3 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring aria-[current=page]:bg-gray-4 aria-[current=page]:font-medium aria-[current=page]:text-foreground';
</script>

{#if shell.project && shell.workspace}
	{@const ws = shell.workspace.slug}
	{@const pid = shell.project.id}
	<nav
		aria-label={m.nav_project_label()}
		class={cn('flex w-56 shrink-0 flex-col gap-4 border-r bg-surface p-3', className)}
	>
		<p class="truncate px-2 text-sm font-semibold" title={shell.project.name}>
			{shell.project.name}
		</p>
		<ul class="grid gap-0.5">
			<li>
				<a
					class={link}
					href={to.project(ws, pid)}
					aria-current={pathname === to.project(ws, pid) ? 'page' : undefined}
					onclick={onnavigate}
				>
					{m.nav_environments()}
				</a>
			</li>
			<li>
				<a
					class={link}
					href={to.projectSettings(ws, pid)}
					aria-current={isActive(pathname, to.projectSettings(ws, pid)) ? 'page' : undefined}
					onclick={onnavigate}
				>
					{m.nav_project_settings()}
				</a>
			</li>
		</ul>
		{#if shell.has('variables') && shell.environments.length > 0}
			<div class="grid gap-1">
				<p class="px-2 text-xs font-medium text-gray-11">{m.nav_variables()}</p>
				<ul class="grid gap-0.5">
					{#each shell.environments as env (env.id)}
						{@const href = to.variables(ws, pid, env.name)}
						<li>
							<a
								class={link}
								{href}
								aria-current={pathname === href ? 'page' : undefined}
								onclick={onnavigate}
							>
								<span
									class={cn(
										'size-1.5 shrink-0 rounded-full',
										env.kind === 'production' ? 'bg-warning-text' : 'bg-gray-8'
									)}
									aria-hidden="true"
								></span>
								<span class="truncate font-mono text-[12.5px]">{env.name}</span>
								{#if env.kind === 'production'}
									<span class="sr-only">({m.env_kind_production()})</span>
								{/if}
								<span class="ml-auto text-xs text-gray-11 tabular-nums">{env.variables_count}</span>
							</a>
						</li>
					{/each}
				</ul>
			</div>
		{/if}
	</nav>
{:else if shell.operator && isActive(pathname, to.servers())}
	<nav
		aria-label={m.nav_servers_label()}
		class={cn('flex w-56 shrink-0 flex-col gap-1 border-r bg-surface p-3', className)}
	>
		<p class="px-2 pb-2 text-sm font-semibold">{m.nav_servers()}</p>
		{#each serversNav(shell) as item (item.id)}
			<a
				class={link}
				href={item.href}
				aria-current={isActive(pathname, item.href, item.exact) ? 'page' : undefined}
				onclick={onnavigate}
			>
				{item.label}
			</a>
		{/each}
	</nav>
{:else if pathname.startsWith(to.account())}
	<nav
		aria-label={m.nav_account_label()}
		class={cn('flex w-56 shrink-0 flex-col gap-1 border-r bg-surface p-3', className)}
	>
		<p class="px-2 pb-2 text-sm font-semibold">{m.nav_account()}</p>
		{#each [{ href: to.account(), label: m.nav_profile() }, { href: to.security(), label: m.nav_security() }, { href: to.sessions(), label: m.nav_sessions() }] as item (item.href)}
			<a
				class={link}
				href={item.href}
				aria-current={pathname === item.href ? 'page' : undefined}
				onclick={onnavigate}
			>
				{item.label}
			</a>
		{/each}
	</nav>
{/if}
