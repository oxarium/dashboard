<script lang="ts">
	import EmptyState from '#lib/components/common/EmptyState.svelte';
	import Card from '#lib/components/common/Card.svelte';
	import PageHeader from '#lib/components/common/PageHeader.svelte';
	import QueryError from '#lib/components/common/QueryError.svelte';
	import RowsSkeleton from '#lib/components/common/RowsSkeleton.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import PaymentsTable from '#lib/features/admin/PaymentsTable.svelte';
	import { adminPaymentsQuery } from '#lib/features/admin/api.js';
	import { formatNumber } from '#lib/i18n/format.js';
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

{#if queue.isError && !queue.data}
	<QueryError error={queue.error} retry={() => queue.refetch()} />
{:else}
	<Card
		title={m.admin_approvals()}
		count={queue.data && !queue.hasNextPage ? formatNumber(list.length) : undefined}
		flush
	>
		{#if queue.isPending}
			<div class="px-5"><RowsSkeleton rows={4} columns={5} /></div>
		{:else if list.length === 0}
			<div class="px-5">
				<EmptyState icon="stamp" title={m.admin_approvals_empty()} />
			</div>
		{:else}
			<PaymentsTable rows={list} card />
			{#if queue.hasNextPage}
				<div class="flex justify-center border-t border-line px-5 py-3">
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
	</Card>
{/if}
