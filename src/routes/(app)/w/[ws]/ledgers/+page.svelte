<script lang="ts">
	import EmptyState from '#lib/components/common/EmptyState.svelte';
	import PageHeader from '#lib/components/common/PageHeader.svelte';
	import PillarUnavailable from '#lib/components/common/PillarUnavailable.svelte';
	import QueryError from '#lib/components/common/QueryError.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Skeleton } from '#lib/components/ui/skeleton/index.js';
	import { ledgersQuery, MAX_LEDGERS } from '#lib/features/ledger/api.js';
	import LedgerDialog from '#lib/features/ledger/LedgerDialog.svelte';
	import { ledgerAmount } from '#lib/features/ledger/units.js';
	import { projectsQuery } from '#lib/features/projects/api.js';
	import { useShell } from '#lib/features/shell/context.svelte.js';
	import { m } from '#lib/paraglide/messages.js';
	import { to } from '#lib/routes.js';
	import CircleAlertIcon from '@lucide/svelte/icons/circle-alert';
	import Icon from '@lucide/svelte/icons/coins';
	import { createInfiniteQuery, createQuery } from '@tanstack/svelte-query';

	const shell = useShell();
	const ws = $derived(shell.workspace!);
	const admin = $derived(shell.can('admin'));
	const ledgers = createQuery(() => ({ ...ledgersQuery(ws.id), enabled: shell.has('ledger') }));
	const projects = createInfiniteQuery(() => ({
		...projectsQuery(ws.id),
		enabled: shell.has('ledger') && shell.has('projects')
	}));
	const projectList = $derived(projects.data?.pages.flatMap((page) => page.data) ?? []);
	const scopeLabel = (projectId: string | null) =>
		projectId
			? (projectList.find((p) => p.id === projectId)?.name ?? m.ledger_scope_project())
			: m.ledger_scope_workspace();

	let creating = $state(false);
	const full = $derived((ledgers.data?.length ?? 0) >= MAX_LEDGERS);
</script>

<svelte:head><title>{m.nav_ledgers()} · {ws.name}</title></svelte:head>

{#if !shell.has('ledger')}
	<PillarUnavailable name={m.nav_ledgers()} icon={Icon} />
{:else}
	<PageHeader title={m.nav_ledgers()}>
		{#snippet actions()}
			{#if admin && (ledgers.data?.length ?? 0) > 0}
				<Button
					disabled={full}
					title={full ? m.ledger_limit({ max: MAX_LEDGERS }) : undefined}
					onclick={() => (creating = true)}
				>
					{m.ledger_new()}
				</Button>
			{/if}
		{/snippet}
	</PageHeader>

	{#if ledgers.isPending}
		<div class="grid gap-4 sm:grid-cols-2 xl:grid-cols-3" aria-busy="true">
			<Skeleton class="h-36 rounded-xl" />
			<Skeleton class="h-36 rounded-xl" />
		</div>
	{:else if ledgers.isError}
		<QueryError error={ledgers.error} retry={() => ledgers.refetch()} />
	{:else if ledgers.data.length === 0}
		<EmptyState title={m.ledger_empty()} note={m.ledger_empty_note()} icon={Icon}>
			{#snippet action()}
				{#if admin}
					<Button onclick={() => (creating = true)}>{m.ledger_new()}</Button>
				{/if}
			{/snippet}
		</EmptyState>
	{:else}
		<ul class="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
			{#each ledgers.data as ledger (ledger.name)}
				<li
					class="relative grid gap-4 card p-4 transition-shadow hover:shadow-[var(--elev-md),var(--edge)]"
				>
					<div class="flex items-baseline gap-2">
						<a
							href={to.ledger(ws.slug, ledger.name)}
							class="min-w-0 truncate rounded font-mono text-sm font-medium outline-none after:absolute after:inset-0 after:rounded-xl focus-visible:after:ring-2 focus-visible:after:ring-ring"
						>
							{ledger.name}
						</a>
						<span class="ml-auto shrink-0 truncate text-[13px] text-gray-11">
							{scopeLabel(ledger.project_id)}
						</span>
					</div>
					<div class="grid gap-0.5">
						<span class="text-2xl font-semibold tracking-tight tabular-nums">
							{ledgerAmount(ledger.total, ledger)}
						</span>
						<span class="text-sm text-gray-11">
							{m.ledger_accounts({ count: ledger.accounts })}
						</span>
					</div>
					{#if ledger.integrity.status === 'failed'}
						<p class="flex items-center gap-1.5 text-[13px] text-danger-text">
							<CircleAlertIcon class="size-4 shrink-0" aria-hidden="true" />
							{m.ledger_integrity_failed()}
						</p>
					{/if}
				</li>
			{/each}
		</ul>
	{/if}

	{#if admin}
		<LedgerDialog bind:open={creating} workspaceId={ws.id} projects={projectList} />
	{/if}
{/if}
