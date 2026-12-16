<script lang="ts">
	import EmptyState from '#lib/components/common/EmptyState.svelte';
	import PageHeader from '#lib/components/common/PageHeader.svelte';
	import QueryError from '#lib/components/common/QueryError.svelte';
	import RowsSkeleton from '#lib/components/common/RowsSkeleton.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import PaymentsTable from '#lib/features/admin/PaymentsTable.svelte';
	import { adminPaymentsQuery } from '#lib/features/admin/api.js';
	import { m } from '#lib/paraglide/messages.js';
	import { createInfiniteQuery } from '@tanstack/svelte-query';

	// Manual transfers with a proof, waiting for an operator to check the bank account.
	const queue = createInfiniteQuery(() => ({
		...adminPaymentsQuery({ review: true }),
		refetchInterval: 30_000
	}));
	const list = $derived(queue.data?.pages.flatMap((p) => p.data) ?? []);
</script>

<PageHeader title={m.admin_approvals()} />

{#if queue.isPending}
	<RowsSkeleton rows={4} columns={5} />
{:else if queue.isError && !queue.data}
	<QueryError error={queue.error} retry={() => queue.refetch()} />
{:else if list.length === 0}
	<EmptyState icon="stamp" title={m.admin_approvals_empty()} />
{:else}
	<PaymentsTable rows={list} card />
	{#if queue.hasNextPage}
		<div class="mt-3 flex justify-center">
			<Button
				variant="outline"
				size="sm"
				disabled={queue.isFetchingNextPage}
				onclick={() => queue.fetchNextPage()}
			>
				{m.action_load_more()}
			</Button>
		</div>
	{/if}
{/if}
