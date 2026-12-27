<script lang="ts">
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import { queryClient } from '#lib/api/query-client.js';
	import { ApiError } from '#lib/api/errors.js';
	import Card from '#lib/components/common/Card.svelte';
	import ConfirmDialog from '#lib/components/common/ConfirmDialog.svelte';
	import EmptyState from '#lib/components/common/EmptyState.svelte';
	import PageHeader from '#lib/components/common/PageHeader.svelte';
	import PillarUnavailable from '#lib/components/common/PillarUnavailable.svelte';
	import QueryError from '#lib/components/common/QueryError.svelte';
	import RelativeTime from '#lib/components/common/RelativeTime.svelte';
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
	import { IN_CARD } from '#lib/components/data/table-in-card.js';
	import { dateTime, formatNumber, relativeTime } from '#lib/i18n/format.js';
	import { m } from '#lib/paraglide/messages.js';
	import { to } from '#lib/routes.js';
	import { cn } from '#lib/utils.js';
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
	<PillarUnavailable name={m.nav_ledgers()} />
{:else}
	{#if ledgers.isPending}
		<RowsSkeleton rows={5} columns={3} />
	{:else if ledgers.isError}
		<QueryError error={ledgers.error} retry={() => ledgers.refetch()} />
	{:else if !ledger}
		<EmptyState title={m.error_not_found()}>
			{#snippet action()}
				<Button href={to.ledgers(ws.slug)} variant="outline">{m.ledger_back()}</Button>
			{/snippet}
		</EmptyState>
	{:else}
		<PageHeader title={ledger.name} back={{ href: to.ledgers(ws.slug), label: m.ledger_back() }}>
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
			<div role="alert" class="mb-5">
				<Card title={m.ledger_integrity_failed()} danger>
					{#if ledger.integrity.checked_at}
						<p class="text-sm">
							{m.ledger_integrity_note({ when: relativeTime(ledger.integrity.checked_at) })}
						</p>
					{/if}
				</Card>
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
			<EmptyState title={m.ledger_needs_developer()} />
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
			</div>

			{#if tab === 'balances'}
				{#if balances.isPending}
					<RowsSkeleton rows={6} columns={3} />
				{:else if balances.isError}
					<QueryError error={balances.error} retry={() => balances.refetch()} />
				{:else}
					<Card title={m.ledger_tab_balances()} flush>
						{#if accounts.length === 0}
							<div class="px-5 py-2"><EmptyState title={m.ledger_balances_empty()} /></div>
						{:else}
							<Table.Root
								more={{
									has: balances.hasNextPage,
									loading: balances.isFetchingNextPage,
									load: () => balances.fetchNextPage()
								}}
								class={IN_CARD}
							>
								<Table.Header>
									<Table.Row class="hover:bg-transparent">
										<Table.Head>{m.ledger_col_user()}</Table.Head>
										<Table.Head class="hidden text-right sm:table-cell">
											{m.ledger_balance()}
										</Table.Head>
										<Table.Head class="hidden text-right sm:table-cell">
											{m.ledger_col_updated()}
										</Table.Head>
										<Table.Head class="sm:w-40">
											<span class="sr-only">{m.field_actions()}</span>
										</Table.Head>
									</Table.Row>
								</Table.Header>
								<Table.Body>
									{#each accounts as account (account.user_id)}
										<Table.Row>
											<Table.Cell class="max-w-64 truncate font-medium max-sm:max-w-40">
												{account.email}
												<!-- On a phone the balance is under the address, and the buttons in sight. -->
												<span
													class={cn(
														'block text-sm font-normal tabular-nums sm:hidden',
														account.balance < 0 ? 'text-danger-text' : 'text-gray-11'
													)}
												>
													{ledgerAmount(account.balance, ledger)}
												</span>
											</Table.Cell>
											<Table.Cell
												class={cn(
													'hidden text-right whitespace-nowrap tabular-nums sm:table-cell',
													account.balance < 0 && 'text-danger-text'
												)}
											>
												{ledgerAmount(account.balance, ledger)}
											</Table.Cell>
											<Table.Cell class="hidden text-right text-gray-11 sm:table-cell">
												<RelativeTime iso={account.updated_at} />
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
						{/if}
					</Card>
				{/if}
			{:else if entries.isPending}
				<RowsSkeleton rows={6} columns={4} />
			{:else if entries.isError}
				<QueryError error={entries.error} retry={() => entries.refetch()} />
			{:else}
				<Card
					title={person ? m.ledger_entries_of({ email: person.email }) : m.ledger_tab_entries()}
					flush
				>
					{#snippet actions()}
						{#if person}
							<Button variant="ghost" size="sm" onclick={() => (person = undefined)}>
								{m.ledger_show_all()}
							</Button>
						{/if}
					{/snippet}
					{#if lines.length === 0}
						<div class="px-5 py-2"><EmptyState title={m.ledger_entries_empty()} /></div>
					{:else}
						<div class={cn('transition-opacity', entries.isPlaceholderData && 'opacity-60')}>
							<Table.Root
								more={{
									has: entries.hasNextPage,
									loading: entries.isFetchingNextPage,
									load: () => entries.fetchNextPage()
								}}
								class={IN_CARD}
							>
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
														<RelativeTime iso={entry.created_at} />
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
												{entry.direction === 'credit' ? '+' : '−'}{ledgerAmount(
													entry.amount,
													ledger
												)}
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
					{/if}
				</Card>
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
