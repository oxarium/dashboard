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
	import ComputeTable from '#lib/features/admin/ComputeTable.svelte';
	import SearchBox from '#lib/features/admin/SearchBox.svelte';
	import { adminComputeQuery, type ComputeFilters } from '#lib/features/admin/api.js';
	import { nodesQuery } from '#lib/features/fleet/api.js';
	import { formatNumber } from '#lib/i18n/format.js';
	import { m } from '#lib/paraglide/messages.js';
	import { to, withQuery } from '#lib/routes.js';
	import { createInfiniteQuery, createQuery, keepPreviousData } from '@tanstack/svelte-query';

	const KINDS = ['service', 'database'] as const;
	const KIND_LABEL = { service: m.admin_kind_services, database: m.nav_databases };

	const params = $derived(page.url.searchParams);
	const q = $derived(params.get('q') ?? '');
	const kind = $derived(
		(KINDS as readonly string[]).includes(params.get('kind') ?? '')
			? (params.get('kind') as (typeof KINDS)[number])
			: undefined
	);
	const nodeId = $derived(params.get('node') || undefined);
	const filters = $derived<ComputeFilters>({
		...(q ? { q } : {}),
		...(kind ? { kind } : {}),
		...(nodeId ? { nodeId } : {})
	});
	const filtered = $derived(Boolean(q || kind || nodeId));

	const compute = createInfiniteQuery(() => ({
		...adminComputeQuery(filters),
		placeholderData: keepPreviousData
	}));
	const list = $derived(compute.data?.pages.flatMap((p) => p.data) ?? []);

	const nodes = createQuery(() => ({ ...nodesQuery({}), refetchInterval: false as const }));
	const nodeName = $derived((nodes.data ?? []).find((n) => n.id === nodeId)?.hostname);

	function setFilter(next: { kind?: string; node?: string }) {
		const query: Record<string, string> = q ? { q } : {};
		const k = 'kind' in next ? next.kind : kind;
		const n = 'node' in next ? next.node : nodeId;
		if (k) query.kind = k;
		if (n) query.node = n;
		void goto(withQuery(to.adminCompute(), query), { replace: true, reset: false });
	}
</script>

<PageHeader title={m.nav_compute()} />

<div class="mb-3 flex flex-wrap items-center gap-2">
	<SearchBox label={m.admin_search_compute()} path={to.adminCompute()} />
	<Select.Root
		type="single"
		value={kind ?? ''}
		onValueChange={(value) => setFilter({ kind: value })}
	>
		<Select.Trigger size="sm" aria-label={m.admin_filter_kind()} class="min-w-32">
			{kind ? KIND_LABEL[kind]() : m.admin_all_kinds()}
		</Select.Trigger>
		<Select.Content>
			<Select.Item value="" label={m.admin_all_kinds()}>{m.admin_all_kinds()}</Select.Item>
			{#each KINDS as option (option)}
				<Select.Item value={option} label={KIND_LABEL[option]()}>
					{KIND_LABEL[option]()}
				</Select.Item>
			{/each}
		</Select.Content>
	</Select.Root>
	<Select.Root
		type="single"
		value={nodeId ?? ''}
		onValueChange={(value) => setFilter({ node: value })}
	>
		<Select.Trigger size="sm" aria-label={m.admin_db_filter_node()} class="min-w-36">
			{nodeName ?? m.admin_db_all_nodes()}
		</Select.Trigger>
		<Select.Content>
			<Select.Item value="" label={m.admin_db_all_nodes()}>{m.admin_db_all_nodes()}</Select.Item>
			{#each nodes.data ?? [] as node (node.id)}
				<Select.Item value={node.id} label={node.hostname}>
					<span class="font-mono text-[13px]">{node.hostname}</span>
					<span class="ml-auto text-xs text-gray-11">{node.pool}</span>
				</Select.Item>
			{/each}
		</Select.Content>
	</Select.Root>
	{#if filtered}
		<Button variant="ghost" size="sm" href={to.adminCompute()} data-sveltekit-replacestate>
			{m.audit_clear_filters()}
		</Button>
	{/if}
</div>

{#if compute.isError && !compute.data}
	<QueryError error={compute.error} retry={() => compute.refetch()} />
{:else}
	<Card
		title={m.nav_compute()}
		count={compute.data && !compute.hasNextPage ? formatNumber(list.length) : undefined}
		flush
	>
		{#if compute.isPending}
			<div class="px-5"><RowsSkeleton rows={8} columns={6} /></div>
		{:else if list.length === 0}
			<div class="px-5">
				<EmptyState
					icon="container"
					title={filtered ? m.admin_empty_filtered() : m.admin_compute_empty()}
				/>
			</div>
		{:else}
			<div aria-busy={compute.isPlaceholderData}>
				<ComputeTable rows={list} card />
			</div>
			{#if compute.hasNextPage}
				<div class="flex justify-center border-t border-line px-5 py-3">
					<Button
						variant="outline"
						size="sm"
						disabled={compute.isFetchingNextPage}
						onclick={() => compute.fetchNextPage()}
					>
						{m.action_load_more()}
					</Button>
				</div>
			{/if}
		{/if}
	</Card>
{/if}
