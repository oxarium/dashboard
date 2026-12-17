<script lang="ts">
	import Card from '#lib/components/common/Card.svelte';
	import EmptyState from '#lib/components/common/EmptyState.svelte';
	import PageHeader from '#lib/components/common/PageHeader.svelte';
	import PillarUnavailable from '#lib/components/common/PillarUnavailable.svelte';
	import QueryError from '#lib/components/common/QueryError.svelte';
	import RowsSkeleton from '#lib/components/common/RowsSkeleton.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { ledgersQuery, MAX_LEDGERS } from '#lib/features/ledger/api.js';
	import LedgerDialog from '#lib/features/ledger/LedgerDialog.svelte';
	import { ledgerAmount } from '#lib/features/ledger/units.js';
	import { projectsQuery } from '#lib/features/projects/api.js';
	import { useShell } from '#lib/features/shell/context.svelte.js';
	import { formatNumber } from '#lib/i18n/format.js';
	import { m } from '#lib/paraglide/messages.js';
	import { to } from '#lib/routes.js';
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
	<PillarUnavailable name={m.nav_ledgers()} />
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
		<RowsSkeleton rows={2} columns={3} />
	{:else if ledgers.isError}
		<QueryError error={ledgers.error} retry={() => ledgers.refetch()} />
	{:else}
		<Card
			title={m.nav_ledgers()}
			count={ledgers.data.length > 0 ? formatNumber(ledgers.data.length) : undefined}
			flush
			class="max-w-4xl"
		>
			{#if ledgers.data.length === 0}
				<div class="px-5 py-2">
					<EmptyState icon="book-open" title={m.ledger_empty()} note={m.ledger_empty_note()}>
						{#snippet action()}
							{#if admin}
								<Button onclick={() => (creating = true)}>{m.ledger_new()}</Button>
							{/if}
						{/snippet}
					</EmptyState>
				</div>
			{:else}
				<ul class="rows text-sm">
					{#each ledgers.data as ledger (ledger.name)}
						{@const failed = ledger.integrity.status === 'failed'}
						<li class="row flex-wrap gap-y-0.5 py-2">
							{#if failed}<span class="hang dot text-red" aria-hidden="true"></span>{/if}
							<a
								href={to.ledger(ws.slug, ledger.name)}
								data-row
								class="min-w-0 truncate rounded-sm font-mono text-[13px] font-medium outline-none after:absolute after:inset-0 focus-visible:after:ring-2 focus-visible:after:ring-ring sm:w-56"
							>
								{ledger.name}
							</a>
							<span class="min-w-0 flex-1 truncate text-gray-11 max-sm:hidden">
								{#if failed}
									<span class="text-danger-text">{m.ledger_integrity_failed()}</span>
								{:else}
									{scopeLabel(ledger.project_id)}
								{/if}
							</span>
							<span class="text-gray-11 max-sm:ml-auto sm:w-32 sm:text-right">
								{m.ledger_accounts({ count: ledger.accounts })}
							</span>
							<span class="font-medium max-sm:w-full sm:w-44 sm:text-right">
								{ledgerAmount(ledger.total, ledger)}
							</span>
							{#if failed}
								<span class="w-full text-danger-text sm:hidden">{m.ledger_integrity_failed()}</span>
							{/if}
						</li>
					{/each}
				</ul>
			{/if}
		</Card>
	{/if}

	{#if admin}
		<LedgerDialog bind:open={creating} workspaceId={ws.id} projects={projectList} />
	{/if}
{/if}
