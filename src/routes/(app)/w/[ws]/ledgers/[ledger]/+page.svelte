<script lang="ts">
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import { queryClient } from '#lib/api/query-client.js';
	import { ApiError } from '#lib/api/errors.js';
	import ConfirmDialog from '#lib/components/common/ConfirmDialog.svelte';
	import EmptyState from '#lib/components/common/EmptyState.svelte';
	import PageHeader from '#lib/components/common/PageHeader.svelte';
	import PillarUnavailable from '#lib/components/common/PillarUnavailable.svelte';
	import QueryError from '#lib/components/common/QueryError.svelte';
	import RowsSkeleton from '#lib/components/common/RowsSkeleton.svelte';
	import StatStrip from '#lib/components/common/StatStrip.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Table from '#lib/components/ui/table/index.js';
	import AdjustDialog from '#lib/features/ledger/AdjustDialog.svelte';
	import {
		balancesQuery,
		deleteLedger,
		entriesQuery,
		ledgerKeys,
		ledgersQuery,
		type LedgerBalance
	} from '#lib/features/ledger/api.js';
	import Choice from '#lib/features/ledger/Choice.svelte';
	import LedgerDialog from '#lib/features/ledger/LedgerDialog.svelte';
	import { ledgerAmount, ledgerFloor } from '#lib/features/ledger/units.js';
	import { projectsQuery } from '#lib/features/projects/api.js';
	import { useShell } from '#lib/features/shell/context.svelte.js';
	import { dateTime, formatNumber, relativeTime } from '#lib/i18n/format.js';
	import { m } from '#lib/paraglide/messages.js';
	import { to } from '#lib/routes.js';
	import { cn } from '#lib/utils.js';
	import ChevronLeftIcon from '@lucide/svelte/icons/chevron-left';
	import CircleAlertIcon from '@lucide/svelte/icons/circle-alert';
	import Icon from '@lucide/svelte/icons/coins';
	import { createInfiniteQuery, createQuery, keepPreviousData } from '@tanstack/svelte-query';
	import { toast } from 'svelte-sonner';

	const shell = useShell();
	const ws = $derived(shell.workspace!);
	const admin = $derived(shell.can('admin'));
	// Balances and entries name people: the API lists them for developers and above.
	const developer = $derived(shell.can('developer'));
	const name = $derived(page.params.ledger ?? '');

	const ledgers = createQuery(() => ({ ...ledgersQuery(ws.id), enabled: shell.has('ledger') }));
	const ledger = $derived(ledgers.data?.find((l) => l.name === name));
	const projects = createInfiniteQuery(() => ({
		...projectsQuery(ws.id),
		enabled: shell.has('ledger') && shell.has('projects')
	}));
	const projectList = $derived(projects.data?.pages.flatMap((p) => p.data) ?? []);
	const projectName = (id: string | null) =>
		id ? projectList.find((p) => p.id === id)?.name : undefined;

	let tab = $state<'balances' | 'entries'>('balances');
	let person = $state<{ user_id: string; email: string }>();
	const balances = createInfiniteQuery(() => ({
		...balancesQuery(ws.id, name),
		enabled: developer && ledger !== undefined
	}));
	// A person erased since keeps their account row without an address: name them by id.
	const accounts = $derived(
		(balances.data?.pages.flatMap((p) => p.data) ?? []).map((account) => ({
			...account,
			email: account.email ?? m.ledger_unknown_user({ id: account.user_id.slice(0, 8) })
		}))
	);
	const entries = createInfiniteQuery(() => ({
		...entriesQuery(ws.id, name, person?.user_id),
		enabled: developer && ledger !== undefined && tab === 'entries',
		placeholderData: keepPreviousData
	}));
	const lines = $derived(entries.data?.pages.flatMap((p) => p.data) ?? []);
	// An entry carries the address (null once the person was erased); an older server sends only
	// the id, and the address then comes from the balances already on the page.
	const emailOf = (userId: string) =>
		accounts.find((a) => a.user_id === userId)?.email ??
		(person?.user_id === userId ? person.email : m.ledger_unknown_user({ id: userId.slice(0, 8) }));

	let adjusting = $state<LedgerBalance>();
	let adjustOpen = $state(false);
	let editOpen = $state(false);
	let deleteOpen = $state(false);
	async function remove() {
		try {
			await deleteLedger(ws.id, name);
		} catch (error) {
			// `conflict` is "in use": entries, or a top-up product credits it. Other 409s (sign-in
			// off, Workspace DB not ready) keep their own sentence.
			if (error instanceof ApiError && error.code === 'conflict')
				throw new Error(m.ledger_delete_in_use(), { cause: error });
			throw error;
		}
		toast.success(m.ledger_deleted({ name }));
		await goto(to.ledgers(ws.slug));
		void queryClient.invalidateQueries({ queryKey: ledgerKeys.list(ws.id) });
	}
</script>

{#if !shell.has('ledger')}
	<PillarUnavailable name={m.nav_ledgers()} icon={Icon} />
{:else}
	<a
		href={to.ledgers(ws.slug)}
		class="mb-3 inline-flex items-center gap-1 rounded text-sm text-gray-11 outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
	>
		<ChevronLeftIcon class="size-4" aria-hidden="true" />
		{m.ledger_back()}
	</a>
	{#if ledgers.isPending}
		<RowsSkeleton rows={5} columns={3} />
	{:else if ledgers.isError}
		<QueryError error={ledgers.error} retry={() => ledgers.refetch()} />
	{:else if !ledger}
		<EmptyState title={m.error_not_found()} icon={Icon} />
	{:else}
		<PageHeader title={ledger.name}>
			{#snippet actions()}
				{#if admin}
					<Button variant="outline" onclick={() => (editOpen = true)}>{m.action_edit()}</Button>
					{#if ledger.accounts === 0}
						<Button variant="outline" class="text-danger-text" onclick={() => (deleteOpen = true)}>
							{m.action_delete()}
						</Button>
					{/if}
				{/if}
			{/snippet}
			{#snippet meta()}
				<span>{projectName(ledger.project_id) ?? m.ledger_scope_workspace()}</span>
			{/snippet}
		</PageHeader>

		{#if ledger.integrity.status === 'failed'}
			<div
				role="alert"
				class="mb-4 flex items-start gap-2.5 rounded-xl border border-danger/30 bg-danger-subtle px-3.5 py-2.5 text-sm text-danger-text"
			>
				<CircleAlertIcon class="mt-0.5 size-4 shrink-0" aria-hidden="true" />
				<div class="grid gap-0.5">
					<span class="font-medium">{m.ledger_integrity_failed()}</span>
					{#if ledger.integrity.checked_at}
						<span>
							{m.ledger_integrity_note({ when: relativeTime(ledger.integrity.checked_at) })}
						</span>
					{/if}
				</div>
			</div>
		{/if}

		<StatStrip
			class="mb-5"
			stats={[
				{ label: m.ledger_total(), value: ledgerAmount(ledger.total, ledger) },
				{ label: m.ledger_users(), value: formatNumber(ledger.accounts) },
				{
					label: m.ledger_floor(),
					value: ((floor) => (floor === null ? m.ledger_no_floor() : ledgerAmount(floor, ledger)))(
						ledgerFloor(ledger)
					)
				},
				{
					label: m.ledger_credit_by(),
					value:
						ledger.credit_by === 'projects' ? m.ledger_credit_projects() : m.ledger_credit_admins()
				}
			]}
		/>

		{#if !developer}
			<EmptyState title={m.ledger_needs_developer()} icon={Icon} />
		{:else}
			<div class="mb-3 flex flex-wrap items-center gap-3">
				<Choice
					bind:value={tab}
					name="ledger-tab"
					legend={m.nav_ledgers()}
					hideLegend
					options={[
						{ value: 'balances', label: m.ledger_tab_balances() },
						{ value: 'entries', label: m.ledger_tab_entries() }
					]}
				/>
				{#if tab === 'entries' && person}
					<span class="inline-flex min-w-0 items-center gap-2 text-sm">
						<span class="truncate">{m.ledger_entries_of({ email: person.email })}</span>
						<Button variant="ghost" size="sm" onclick={() => (person = undefined)}>
							{m.ledger_show_all()}
						</Button>
					</span>
				{/if}
			</div>

			{#if tab === 'balances'}
				{#if balances.isPending}
					<RowsSkeleton rows={6} columns={3} />
				{:else if balances.isError}
					<QueryError error={balances.error} retry={() => balances.refetch()} />
				{:else if accounts.length === 0}
					<EmptyState title={m.ledger_balances_empty()} icon={Icon} />
				{:else}
					<div class="overflow-hidden card">
						<Table.Root>
							<Table.Header>
								<Table.Row class="hover:bg-transparent">
									<Table.Head>{m.ledger_col_user()}</Table.Head>
									<Table.Head class="text-right">{m.ledger_balance()}</Table.Head>
									<Table.Head class="hidden text-right sm:table-cell">
										{m.ledger_col_updated()}
									</Table.Head>
									<Table.Head class="w-40">
										<span class="sr-only">{m.field_actions()}</span>
									</Table.Head>
								</Table.Row>
							</Table.Header>
							<Table.Body>
								{#each accounts as account (account.user_id)}
									<Table.Row>
										<Table.Cell class="max-w-64 truncate font-medium">{account.email}</Table.Cell>
										<Table.Cell
											class={cn(
												'text-right whitespace-nowrap tabular-nums',
												account.balance < 0 && 'text-danger-text'
											)}
										>
											{ledgerAmount(account.balance, ledger)}
										</Table.Cell>
										<Table.Cell class="hidden text-right text-gray-11 sm:table-cell">
											{relativeTime(account.updated_at)}
										</Table.Cell>
										<Table.Cell class="text-right whitespace-nowrap">
											<Button
												variant="ghost"
												size="sm"
												aria-label={m.ledger_history_named({ email: account.email })}
												onclick={() => {
													person = { user_id: account.user_id, email: account.email };
													tab = 'entries';
												}}
											>
												{m.ledger_history()}
											</Button>
											{#if admin}
												<Button
													variant="ghost"
													size="sm"
													aria-label={m.ledger_adjust_named({ email: account.email })}
													onclick={() => {
														adjusting = account;
														adjustOpen = true;
													}}
												>
													{m.ledger_adjust()}
												</Button>
											{/if}
										</Table.Cell>
									</Table.Row>
								{/each}
							</Table.Body>
						</Table.Root>
					</div>
					{#if balances.hasNextPage}
						<div class="mt-4 flex justify-center">
							<Button
								variant="outline"
								disabled={balances.isFetchingNextPage}
								onclick={() => balances.fetchNextPage()}
							>
								{balances.isFetchingNextPage ? m.state_loading() : m.action_load_more()}
							</Button>
						</div>
					{/if}
				{/if}
			{:else if entries.isPending}
				<RowsSkeleton rows={6} columns={4} />
			{:else if entries.isError}
				<QueryError error={entries.error} retry={() => entries.refetch()} />
			{:else if lines.length === 0}
				<EmptyState title={m.ledger_entries_empty()} icon={Icon} />
			{:else}
				<div
					class={cn(
						'overflow-hidden card transition-opacity',
						entries.isPlaceholderData && 'opacity-60'
					)}
				>
					<Table.Root>
						<Table.Header>
							<Table.Row class="hover:bg-transparent">
								<Table.Head>{m.ledger_col_user()}</Table.Head>
								<Table.Head class="hidden md:table-cell">{m.ledger_col_reason()}</Table.Head>
								<Table.Head class="hidden lg:table-cell">{m.ledger_col_by()}</Table.Head>
								<Table.Head class="text-right">{m.ledger_col_amount()}</Table.Head>
								<Table.Head class="hidden text-right sm:table-cell">
									{m.ledger_col_after()}
								</Table.Head>
							</Table.Row>
						</Table.Header>
						<Table.Body>
							{#each lines as entry (entry.id)}
								<Table.Row>
									<Table.Cell class="max-w-56">
										<div class="grid min-w-0 leading-tight">
											<span class="truncate font-medium">
												{entry.email ?? emailOf(entry.user_id)}
											</span>
											<time
												datetime={entry.created_at}
												title={dateTime(entry.created_at)}
												class="text-[13px] text-gray-11"
											>
												{relativeTime(entry.created_at)}
											</time>
											<span class="truncate text-[13px] text-gray-11 md:hidden">
												{entry.reason}
											</span>
										</div>
									</Table.Cell>
									<Table.Cell class="hidden max-w-64 md:table-cell">
										<div class="grid min-w-0 leading-tight">
											<span class="truncate">{entry.reason}</span>
											{#if entry.reference}
												<span class="truncate font-mono text-[12.5px] text-gray-11">
													{entry.reference}
												</span>
											{/if}
										</div>
									</Table.Cell>
									<Table.Cell class="hidden text-gray-11 lg:table-cell">
										<div class="grid leading-tight">
											<span>{entry.actor}</span>
											{#if projectName(entry.project_id)}
												<span class="text-[13px]">{projectName(entry.project_id)}</span>
											{/if}
										</div>
									</Table.Cell>
									<Table.Cell class="text-right font-medium whitespace-nowrap tabular-nums">
										{entry.direction === 'credit' ? '+' : '−'}{ledgerAmount(entry.amount, ledger)}
									</Table.Cell>
									<Table.Cell
										class="hidden text-right whitespace-nowrap text-gray-11 tabular-nums sm:table-cell"
									>
										{ledgerAmount(entry.balance_after, ledger)}
									</Table.Cell>
								</Table.Row>
							{/each}
						</Table.Body>
					</Table.Root>
				</div>
				{#if entries.hasNextPage}
					<div class="mt-4 flex justify-center">
						<Button
							variant="outline"
							disabled={entries.isFetchingNextPage}
							onclick={() => entries.fetchNextPage()}
						>
							{entries.isFetchingNextPage ? m.state_loading() : m.action_load_more()}
						</Button>
					</div>
				{/if}
			{/if}
		{/if}

		{#if admin}
			<LedgerDialog
				bind:open={editOpen}
				workspaceId={ws.id}
				projects={projectList}
				editing={ledger}
			/>
			{#if adjusting}
				<AdjustDialog bind:open={adjustOpen} workspaceId={ws.id} {ledger} account={adjusting} />
			{/if}
			<ConfirmDialog
				bind:open={deleteOpen}
				title={m.ledger_delete_title({ name: ledger.name })}
				confirmLabel={m.action_delete()}
				onConfirm={remove}
			/>
		{/if}
	{/if}
{/if}
