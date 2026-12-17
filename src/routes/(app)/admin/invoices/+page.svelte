<script lang="ts">
	import { page } from '$app/state';
	import EmptyState from '#lib/components/common/EmptyState.svelte';
	import Card from '#lib/components/common/Card.svelte';
	import PageHeader from '#lib/components/common/PageHeader.svelte';
	import QueryError from '#lib/components/common/QueryError.svelte';
	import RowsSkeleton from '#lib/components/common/RowsSkeleton.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import InvoicesTable from '#lib/features/admin/InvoicesTable.svelte';
	import SearchBox from '#lib/features/admin/SearchBox.svelte';
	import { adminInvoicesQuery } from '#lib/features/admin/api.js';
	import { formatNumber } from '#lib/i18n/format.js';
	import { m } from '#lib/paraglide/messages.js';
	import { to } from '#lib/routes.js';
	import { createInfiniteQuery, keepPreviousData } from '@tanstack/svelte-query';

	const q = $derived(page.url.searchParams.get('q') ?? '');
	const invoices = createInfiniteQuery(() => ({
		...adminInvoicesQuery(q ? { q } : {}),
		placeholderData: keepPreviousData
	}));
	const list = $derived(invoices.data?.pages.flatMap((p) => p.data) ?? []);
</script>

<PageHeader title={m.platform_invoices()} />

<div class="mb-3 flex flex-wrap items-center gap-2">
	<SearchBox label={m.admin_search_invoices()} path={to.adminInvoices()} />
</div>

{#if invoices.isError && !invoices.data}
	<QueryError error={invoices.error} retry={() => invoices.refetch()} />
{:else}
	<Card
		title={m.platform_invoices()}
		count={invoices.data && !invoices.hasNextPage ? formatNumber(list.length) : undefined}
		flush
	>
		{#if invoices.isPending}
			<div class="px-5"><RowsSkeleton rows={8} columns={5} /></div>
		{:else if list.length === 0}
			<div class="px-5">
				<EmptyState
					icon="receipt"
					title={q ? m.admin_empty_filtered() : m.admin_invoices_empty()}
				/>
			</div>
		{:else}
			<div aria-busy={invoices.isPlaceholderData}>
				<InvoicesTable rows={list} card />
			</div>
			{#if invoices.hasNextPage}
				<div class="flex justify-center border-t border-line px-5 py-3">
					<Button
						variant="outline"
						size="sm"
						disabled={invoices.isFetchingNextPage}
						onclick={() => invoices.fetchNextPage()}
					>
						{m.action_load_more()}
					</Button>
				</div>
			{/if}
		{/if}
	</Card>
{/if}
