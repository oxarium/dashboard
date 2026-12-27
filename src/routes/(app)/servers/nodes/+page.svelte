<script lang="ts">
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import type { NodeFilters } from '#lib/api/keys.js';
	import { NODE_HEALTH, POOLS, type NodeHealth, type Pool } from '#lib/api/types.js';
	import Card from '#lib/components/common/Card.svelte';
	import EmptyState from '#lib/components/common/EmptyState.svelte';
	import PageHeader from '#lib/components/common/PageHeader.svelte';
	import QueryError from '#lib/components/common/QueryError.svelte';
	import RowsSkeleton from '#lib/components/common/RowsSkeleton.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Checkbox } from '#lib/components/ui/checkbox/index.js';
	import * as Select from '#lib/components/ui/select/index.js';
	import * as Table from '#lib/components/ui/table/index.js';
	import NodeRow from '#lib/features/fleet/NodeRow.svelte';
	import { nodesQuery } from '#lib/features/fleet/api.js';
	import { healthView } from '#lib/features/fleet/status.js';
	import { IN_CARD } from '#lib/components/data/table-in-card.js';
	import { formatNumber } from '#lib/i18n/format.js';
	import { useShell } from '#lib/features/shell/context.svelte.js';
	import { m } from '#lib/paraglide/messages.js';
	import { to, withQuery } from '#lib/routes.js';
	import { createQuery, keepPreviousData } from '@tanstack/svelte-query';

	// Filters live in the URL, so a filtered view can be shared and survives reloads.
	// Adding a server is the hosted cloud's: a self-hosted install is one server.
	const shell = useShell();
	const params = $derived(page.url.searchParams);
	const pool = $derived(
		(POOLS as readonly string[]).includes(params.get('pool') ?? '')
			? (params.get('pool') as Pool)
			: undefined
	);
	const health = $derived(
		(NODE_HEALTH as readonly string[]).includes(params.get('health') ?? '')
			? (params.get('health') as NodeHealth)
			: undefined
	);
	const includeRemoved = $derived(params.get('removed') === '1');
	const filters = $derived<NodeFilters>({
		...(pool ? { pool } : {}),
		...(health ? { health } : {}),
		...(includeRemoved ? { includeRemoved } : {})
	});
	const filtered = $derived(Boolean(pool || health || includeRemoved));

	const nodes = createQuery(() => ({ ...nodesQuery(filters), placeholderData: keepPreviousData }));

	function setFilter(next: { pool?: string; health?: string; removed?: boolean }) {
		const query: Record<string, string> = {};
		const p = 'pool' in next ? next.pool : pool;
		const h = 'health' in next ? next.health : health;
		const r = 'removed' in next ? next.removed : includeRemoved;
		if (p) query.pool = p;
		if (h) query.health = h;
		if (r) query.removed = '1';
		void goto(withQuery(to.nodes(), query), {
			replace: true,
			reset: false
		});
	}
</script>

<PageHeader title={m.nav_nodes()}>
	{#snippet actions()}
		{#if shell.cloud}
			<Button href={withQuery(to.addServer(), pool ? { pool } : {})}>{m.servers_add()}</Button>
		{/if}
	{/snippet}
</PageHeader>

{#if nodes.isError && !nodes.data}
	<QueryError error={nodes.error} retry={() => nodes.refetch()} />
{:else}
	<Card
		title={m.servers_total()}
		count={nodes.data ? formatNumber(nodes.data.length) : undefined}
		flush
	>
		{#snippet toolbar()}
			<Select.Root
				type="single"
				value={pool ?? ''}
				onValueChange={(value) => setFilter({ pool: value })}
			>
				<Select.Trigger size="sm" aria-label={m.servers_filter_pool()} class="min-w-32">
					{pool ?? m.servers_all_pools()}
				</Select.Trigger>
				<Select.Content>
					<Select.Item value="" label={m.servers_all_pools()}>{m.servers_all_pools()}</Select.Item>
					{#each POOLS as option (option)}
						<Select.Item value={option} label={option}>
							<span class="font-mono text-[13px]">{option}</span>
						</Select.Item>
					{/each}
				</Select.Content>
			</Select.Root>
			<Select.Root
				type="single"
				value={health ?? ''}
				onValueChange={(value) => setFilter({ health: value })}
			>
				<Select.Trigger size="sm" aria-label={m.servers_filter_health()} class="min-w-32">
					{health ? healthView(health).label : m.servers_all_health()}
				</Select.Trigger>
				<Select.Content>
					<Select.Item value="" label={m.servers_all_health()}>
						{m.servers_all_health()}
					</Select.Item>
					{#each NODE_HEALTH as option (option)}
						<Select.Item value={option} label={healthView(option).label}>
							{healthView(option).label}
						</Select.Item>
					{/each}
				</Select.Content>
			</Select.Root>
			<label class="flex items-center gap-2 px-1 text-sm">
				<Checkbox
					checked={includeRemoved}
					onCheckedChange={(checked) => setFilter({ removed: checked })}
				/>
				{m.servers_include_removed()}
			</label>
			{#if filtered}
				<Button variant="ghost" size="sm" href={to.nodes()} data-sveltekit-replacestate>
					{m.audit_clear_filters()}
				</Button>
			{/if}
		{/snippet}
		{#if nodes.isPending}
			<div class="px-5"><RowsSkeleton rows={5} columns={6} /></div>
		{:else if (nodes.data ?? []).length === 0}
			<div class="px-5">
				<EmptyState icon="server" title={filtered ? m.servers_empty_filtered() : m.servers_empty()}>
					{#snippet action()}
						{#if !filtered && shell.cloud}
							<Button href={to.addServer()}>{m.servers_add()}</Button>
						{/if}
					{/snippet}
				</EmptyState>
			</div>
		{:else}
			<div aria-busy={nodes.isPlaceholderData}>
				<Table.Root class={IN_CARD}>
					<Table.Header>
						<Table.Row class="hover:bg-transparent">
							<Table.Head>{m.field_hostname()}</Table.Head>
							<Table.Head class="hidden sm:table-cell">{m.field_pool()}</Table.Head>
							<Table.Head>{m.field_status()}</Table.Head>
							<Table.Head>{m.field_health()}</Table.Head>
							<Table.Head class="hidden lg:table-cell">{m.servers_col_cpu()}</Table.Head>
							<Table.Head class="hidden lg:table-cell">{m.servers_col_memory()}</Table.Head>
							<Table.Head class="hidden xl:table-cell">{m.servers_col_agent()}</Table.Head>
							<Table.Head class="hidden text-right md:table-cell">
								{m.servers_col_last_seen()}
							</Table.Head>
						</Table.Row>
					</Table.Header>
					<Table.Body>
						{#each nodes.data ?? [] as node (node.id)}
							<NodeRow {node} />
						{/each}
					</Table.Body>
				</Table.Root>
			</div>
		{/if}
	</Card>
{/if}
