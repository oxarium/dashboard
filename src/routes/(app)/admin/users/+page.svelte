<script lang="ts">
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import EmptyState from '#lib/components/common/EmptyState.svelte';
	import Card from '#lib/components/common/Card.svelte';
	import PageHeader from '#lib/components/common/PageHeader.svelte';
	import QueryError from '#lib/components/common/QueryError.svelte';
	import RelativeTime from '#lib/components/common/RelativeTime.svelte';
	import RowsSkeleton from '#lib/components/common/RowsSkeleton.svelte';
	import StatePill from '#lib/components/common/StatePill.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Select from '#lib/components/ui/select/index.js';
	import * as Table from '#lib/components/ui/table/index.js';
	import SearchBox from '#lib/features/admin/SearchBox.svelte';
	import { adminAccountsQuery, type AccountFilters } from '#lib/features/admin/api.js';
	import { IN_CARD } from '#lib/components/data/table-in-card.js';
	import { formatNumber } from '#lib/i18n/format.js';
	import { m } from '#lib/paraglide/messages.js';
	import { to, withQuery } from '#lib/routes.js';
	import { createInfiniteQuery, keepPreviousData } from '@tanstack/svelte-query';

	const STATES = ['active', 'disabled', 'operator'] as const;
	type State = (typeof STATES)[number];
	const LABEL: Record<State, () => string> = {
		active: m.admin_state_active,
		disabled: m.admin_state_disabled,
		operator: m.admin_operator
	};

	const params = $derived(page.url.searchParams);
	const q = $derived(params.get('q') ?? '');
	const state = $derived(
		(STATES as readonly string[]).includes(params.get('state') ?? '')
			? (params.get('state') as State)
			: undefined
	);
	const filters = $derived<AccountFilters>({
		...(q ? { q } : {}),
		...(state === 'active' || state === 'disabled' ? { status: state } : {}),
		...(state === 'operator' ? { operator: true } : {})
	});
	const filtered = $derived(Boolean(q || state));

	const accounts = createInfiniteQuery(() => ({
		...adminAccountsQuery(filters),
		placeholderData: keepPreviousData
	}));
	const list = $derived(accounts.data?.pages.flatMap((p) => p.data) ?? []);

	function setState(value: string) {
		const query: Record<string, string> = q ? { q } : {};
		if (value) query.state = value;
		void goto(withQuery(to.adminUsers(), query), { replace: true, reset: false });
	}
</script>

<PageHeader title={m.admin_users()} />

<div class="mb-3 flex flex-wrap items-center gap-2">
	<SearchBox label={m.admin_search_users()} path={to.adminUsers()} />
	<Select.Root type="single" value={state ?? ''} onValueChange={setState}>
		<Select.Trigger size="sm" aria-label={m.admin_filter_state()} class="min-w-32">
			{state ? LABEL[state]() : m.admin_all_states()}
		</Select.Trigger>
		<Select.Content>
			<Select.Item value="" label={m.admin_all_states()}>{m.admin_all_states()}</Select.Item>
			{#each STATES as option (option)}
				<Select.Item value={option} label={LABEL[option]()}>{LABEL[option]()}</Select.Item>
			{/each}
		</Select.Content>
	</Select.Root>
	{#if filtered}
		<Button variant="ghost" size="sm" href={to.adminUsers()} data-sveltekit-replacestate>
			{m.audit_clear_filters()}
		</Button>
	{/if}
</div>

{#if accounts.isError && !accounts.data}
	<QueryError error={accounts.error} retry={() => accounts.refetch()} />
{:else}
	<Card
		title={m.admin_users()}
		count={accounts.data && !accounts.hasNextPage ? formatNumber(list.length) : undefined}
		flush
	>
		{#if accounts.isPending}
			<div class="px-5"><RowsSkeleton rows={8} columns={4} /></div>
		{:else if list.length === 0}
			<div class="px-5">
				<EmptyState
					icon="user-round"
					title={filtered ? m.admin_empty_filtered() : m.admin_users_empty()}
				/>
			</div>
		{:else}
			<div class="overflow-x-auto" aria-busy={accounts.isPlaceholderData}>
				<Table.Root class={IN_CARD}>
					<Table.Header>
						<Table.Row class="hover:bg-transparent">
							<Table.Head>{m.field_name()}</Table.Head>
							<Table.Head class="hidden text-right md:table-cell">
								{m.admin_col_workspaces()}
							</Table.Head>
							<Table.Head class="hidden text-right md:table-cell">
								{m.admin_col_last_seen()}
							</Table.Head>
							<Table.Head class="hidden text-right lg:table-cell">{m.field_created()}</Table.Head>
						</Table.Row>
					</Table.Header>
					<Table.Body>
						{#each list as account (account.id)}
							<Table.Row>
								<Table.Cell class="max-w-80">
									<a
										href={to.adminUser(account.id)}
										class="flex items-center gap-2 hover:underline"
									>
										<span class="truncate font-medium">{account.name}</span>
										{#if account.disabled_at}
											<StatePill tone="broken">{m.admin_state_disabled()}</StatePill>
										{/if}
										{#if account.operator}
											<span class="text-xs text-gray-11">{m.admin_operator()}</span>
										{/if}
									</a>
									<span class="block truncate text-xs text-gray-11">{account.email}</span>
								</Table.Cell>
								<Table.Cell class="hidden text-right tabular-nums md:table-cell">
									{account.workspaces}
								</Table.Cell>
								<Table.Cell class="hidden text-right text-gray-11 md:table-cell">
									{#if account.last_seen_at}<RelativeTime iso={account.last_seen_at} />{:else}–{/if}
								</Table.Cell>
								<Table.Cell class="hidden text-right text-gray-11 lg:table-cell">
									<RelativeTime iso={account.created_at} />
								</Table.Cell>
							</Table.Row>
						{/each}
					</Table.Body>
				</Table.Root>
			</div>
			{#if accounts.hasNextPage}
				<div class="flex justify-center border-t border-line px-5 py-3">
					<Button
						variant="outline"
						size="sm"
						disabled={accounts.isFetchingNextPage}
						onclick={() => accounts.fetchNextPage()}
					>
						{m.action_load_more()}
					</Button>
				</div>
			{/if}
		{/if}
	</Card>
{/if}
