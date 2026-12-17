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
	import WorkspacesTable from '#lib/features/admin/WorkspacesTable.svelte';
	import { adminWorkspacesQuery, type WorkspaceFilters } from '#lib/features/admin/api.js';
	import { formatNumber } from '#lib/i18n/format.js';
	import { m } from '#lib/paraglide/messages.js';
	import { to, withQuery } from '#lib/routes.js';
	import { createInfiniteQuery, keepPreviousData } from '@tanstack/svelte-query';

	// The workspaces on a paid plan; renewals due (the period ends within 7 days, or in grace)
	// and those holding credit are views of the same list.
	const VIEWS = {
		renewal_due: [m.admin_view_renewal_due, { renewalDue: true }],
		credit: [m.admin_view_credit, { credit: true }]
	} as const satisfies Record<string, [() => string, WorkspaceFilters]>;
	type View = keyof typeof VIEWS;

	const raw = $derived(page.url.searchParams.get('view'));
	const view = $derived(raw && raw in VIEWS ? (raw as View) : undefined);
	const filters = $derived<WorkspaceFilters>({ paid: true, ...(view ? VIEWS[view][1] : {}) });

	const subscriptions = createInfiniteQuery(() => ({
		...adminWorkspacesQuery(filters),
		placeholderData: keepPreviousData
	}));
	const list = $derived(subscriptions.data?.pages.flatMap((p) => p.data) ?? []);

	function setView(value: string) {
		const query: Record<string, string> = value ? { view: value } : {};
		void goto(withQuery(to.adminSubscriptions(), query), { replace: true, reset: false });
	}
</script>

<PageHeader title={m.admin_subscriptions()} />

<div class="mb-3 flex flex-wrap items-center gap-2">
	<Select.Root type="single" value={view ?? ''} onValueChange={setView}>
		<Select.Trigger size="sm" aria-label={m.admin_filter_view()} class="min-w-40">
			{view ? VIEWS[view][0]() : m.admin_view_all()}
		</Select.Trigger>
		<Select.Content>
			<Select.Item value="" label={m.admin_view_all()}>{m.admin_view_all()}</Select.Item>
			{#each Object.entries(VIEWS) as [value, [label]] (value)}
				<Select.Item {value} label={label()}>{label()}</Select.Item>
			{/each}
		</Select.Content>
	</Select.Root>
</div>

{#if subscriptions.isError && !subscriptions.data}
	<QueryError error={subscriptions.error} retry={() => subscriptions.refetch()} />
{:else}
	<Card
		title={m.admin_subscriptions()}
		count={subscriptions.data && !subscriptions.hasNextPage ? formatNumber(list.length) : undefined}
		flush
	>
		{#if subscriptions.isPending}
			<div class="px-5"><RowsSkeleton rows={8} columns={6} /></div>
		{:else if list.length === 0}
			<div class="px-5">
				<EmptyState
					icon="repeat"
					title={view ? m.admin_empty_filtered() : m.admin_subscriptions_empty()}
				/>
			</div>
		{:else}
			<div aria-busy={subscriptions.isPlaceholderData}>
				<WorkspacesTable rows={list} money card />
			</div>
			{#if subscriptions.hasNextPage}
				<div class="flex justify-center border-t border-line px-5 py-3">
					<Button
						variant="outline"
						size="sm"
						disabled={subscriptions.isFetchingNextPage}
						onclick={() => subscriptions.fetchNextPage()}
					>
						{m.action_load_more()}
					</Button>
				</div>
			{/if}
		{/if}
	</Card>
{/if}
