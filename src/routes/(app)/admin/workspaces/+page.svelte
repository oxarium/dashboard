<script lang="ts">
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import EmptyState from '#lib/components/common/EmptyState.svelte';
	import Card from '#lib/components/common/Card.svelte';
	import PageHeader from '#lib/components/common/PageHeader.svelte';
	import QueryError from '#lib/components/common/QueryError.svelte';
	import RowsSkeleton from '#lib/components/common/RowsSkeleton.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Select from '#lib/components/ui/select/index.js';
	import SearchBox from '#lib/features/admin/SearchBox.svelte';
	import WorkspacesTable from '#lib/features/admin/WorkspacesTable.svelte';
	import {
		adminWorkspacesQuery,
		type AdminWorkspaceStatus,
		type PlatformPlanName,
		type WorkspaceFilters
	} from '#lib/features/admin/api.js';
	import { planName } from '#lib/features/platform/text.js';
	import { formatNumber } from '#lib/i18n/format.js';
	import { m } from '#lib/paraglide/messages.js';
	import { to, withQuery } from '#lib/routes.js';
	import { createInfiniteQuery, keepPreviousData } from '@tanstack/svelte-query';

	const PLANS: PlatformPlanName[] = ['free', 'pro', 'team', 'enterprise'];
	const STATES: [AdminWorkspaceStatus, () => string][] = [
		['active', m.admin_state_active],
		['pending_payment', m.admin_ws_pending_payment],
		['grace', m.admin_ws_grace],
		['suspended', m.admin_state_suspended],
		['pending_deletion', m.admin_ws_pending_deletion]
	];

	const params = $derived(page.url.searchParams);
	const q = $derived(params.get('q') ?? '');
	const plan = $derived(PLANS.find((p) => p === params.get('plan')));
	const status = $derived(STATES.find(([s]) => s === params.get('status')));
	const filters = $derived<WorkspaceFilters>({
		...(q ? { q } : {}),
		...(plan ? { plan } : {}),
		...(status ? { status: status[0] } : {})
	});
	const filtered = $derived(Boolean(q || plan || status));

	const workspaces = createInfiniteQuery(() => ({
		...adminWorkspacesQuery(filters),
		placeholderData: keepPreviousData
	}));
	const list = $derived(workspaces.data?.pages.flatMap((p) => p.data) ?? []);

	function set(name: 'plan' | 'status', value: string) {
		const query = Object.fromEntries(params);
		if (value) query[name] = value;
		else delete query[name];
		void goto(withQuery(to.adminWorkspaces(), query), { replace: true, reset: false });
	}
</script>

<PageHeader title={m.admin_workspaces()} />

<div class="mb-3 flex flex-wrap items-center gap-2">
	<SearchBox label={m.admin_search_workspaces()} path={to.adminWorkspaces()} />
	<Select.Root type="single" value={plan ?? ''} onValueChange={(v) => set('plan', v)}>
		<Select.Trigger size="sm" aria-label={m.admin_filter_plan()} class="min-w-32">
			{plan ? planName(plan) : m.admin_all_plans()}
		</Select.Trigger>
		<Select.Content>
			<Select.Item value="" label={m.admin_all_plans()}>{m.admin_all_plans()}</Select.Item>
			{#each PLANS as p (p)}
				<Select.Item value={p} label={planName(p)}>{planName(p)}</Select.Item>
			{/each}
		</Select.Content>
	</Select.Root>
	<Select.Root type="single" value={status?.[0] ?? ''} onValueChange={(v) => set('status', v)}>
		<Select.Trigger size="sm" aria-label={m.admin_filter_state()} class="min-w-32">
			{status ? status[1]() : m.admin_all_states()}
		</Select.Trigger>
		<Select.Content>
			<Select.Item value="" label={m.admin_all_states()}>{m.admin_all_states()}</Select.Item>
			{#each STATES as [value, label] (value)}
				<Select.Item {value} label={label()}>{label()}</Select.Item>
			{/each}
		</Select.Content>
	</Select.Root>
	{#if filtered}
		<Button variant="ghost" size="sm" href={to.adminWorkspaces()} data-sveltekit-replacestate>
			{m.audit_clear_filters()}
		</Button>
	{/if}
</div>

{#if workspaces.isError && !workspaces.data}
	<QueryError error={workspaces.error} retry={() => workspaces.refetch()} />
{:else}
	<Card
		title={m.admin_workspaces()}
		count={workspaces.data && !workspaces.hasNextPage ? formatNumber(list.length) : undefined}
		flush
	>
		{#if workspaces.isPending}
			<div class="px-5"><RowsSkeleton rows={8} columns={6} /></div>
		{:else if list.length === 0}
			<div class="px-5">
				<EmptyState
					icon="building"
					title={filtered ? m.admin_empty_filtered() : m.admin_workspaces_empty()}
				/>
			</div>
		{:else}
			<div aria-busy={workspaces.isPlaceholderData}>
				<WorkspacesTable rows={list} card />
			</div>
			{#if workspaces.hasNextPage}
				<div class="flex justify-center border-t border-line px-5 py-3">
					<Button
						variant="outline"
						size="sm"
						disabled={workspaces.isFetchingNextPage}
						onclick={() => workspaces.fetchNextPage()}
					>
						{m.action_load_more()}
					</Button>
				</div>
			{/if}
		{/if}
	</Card>
{/if}
