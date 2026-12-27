<script lang="ts">
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import type { DatabaseFilters } from '#lib/features/databases/keys.js';
	import type { DatabaseStatus, DatabaseTier } from '#lib/api/types.js';
	import { DATABASE_STATUSES, DATABASE_TIERS } from '#lib/features/databases/constants.js';
	import Card from '#lib/components/common/Card.svelte';
	import EmptyState from '#lib/components/common/EmptyState.svelte';
	import PageHeader from '#lib/components/common/PageHeader.svelte';
	import QueryError from '#lib/components/common/QueryError.svelte';
	import RelativeTime from '#lib/components/common/RelativeTime.svelte';
	import RowsSkeleton from '#lib/components/common/RowsSkeleton.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Select from '#lib/components/ui/select/index.js';
	import * as Table from '#lib/components/ui/table/index.js';
	import { adminDatabasesQuery } from '#lib/features/databases/api.js';
	import { databaseStatusView, tierLabel } from '#lib/features/databases/status.js';
	import StatusBadge from '#lib/features/fleet/StatusBadge.svelte';
	import { nodesQuery } from '#lib/features/fleet/api.js';
	import { IN_CARD } from '#lib/components/data/table-in-card.js';
	import { bytes, bytesOf } from '#lib/features/fleet/units.js';
	import { useShell } from '#lib/features/shell/context.svelte.js';
	import { formatNumber } from '#lib/i18n/format.js';
	import { m } from '#lib/paraglide/messages.js';
	import { to, withQuery } from '#lib/routes.js';
	import { createInfiniteQuery, createQuery, keepPreviousData } from '@tanstack/svelte-query';

	// A self-hosted server has no plans: no tier to filter by or to list.
	const shell = useShell();

	// Filters live in the URL, so a filtered view can be shared and survives reloads.
	const params = $derived(page.url.searchParams);
	const nodeId = $derived(params.get('node') || undefined);
	const tier = $derived(
		(DATABASE_TIERS as readonly string[]).includes(params.get('tier') ?? '')
			? (params.get('tier') as DatabaseTier)
			: undefined
	);
	const status = $derived(
		(DATABASE_STATUSES as readonly string[]).includes(params.get('status') ?? '')
			? (params.get('status') as DatabaseStatus)
			: undefined
	);
	const filters = $derived<DatabaseFilters>({
		...(nodeId ? { nodeId } : {}),
		...(tier ? { tier } : {}),
		...(status ? { status } : {})
	});
	const filtered = $derived(Boolean(nodeId || tier || status));

	const databases = createInfiniteQuery(() => ({
		...adminDatabasesQuery(filters),
		placeholderData: keepPreviousData
	}));
	const list = $derived(databases.data?.pages.flatMap((p) => p.data) ?? []);

	// Database servers for the filter: the db pools only.
	const nodes = createQuery(() => ({ ...nodesQuery({}), refetchInterval: false as const }));
	const dbNodes = $derived(
		(nodes.data ?? []).filter((n) => n.pool === 'db-free' || n.pool === 'db-paid')
	);
	const nodeName = $derived(dbNodes.find((n) => n.id === nodeId)?.hostname);

	function setFilter(next: { node?: string; tier?: string; status?: string }) {
		const query: Record<string, string> = {};
		const n = 'node' in next ? next.node : nodeId;
		const t = 'tier' in next ? next.tier : tier;
		const s = 'status' in next ? next.status : status;
		if (n) query.node = n;
		if (t) query.tier = t;
		if (s) query.status = s;
		void goto(withQuery(to.adminDatabases(), query), { replace: true, reset: false });
	}
</script>

<PageHeader title={m.nav_databases()} />

{#if databases.isError && !databases.data}
	<QueryError error={databases.error} retry={() => databases.refetch()} />
{:else}
	<Card
		title={m.nav_databases()}
		count={databases.data && !databases.hasNextPage ? formatNumber(list.length) : undefined}
		flush
	>
		{#snippet toolbar()}
			<Select.Root
				type="single"
				value={nodeId ?? ''}
				onValueChange={(value) => setFilter({ node: value })}
			>
				<Select.Trigger size="sm" aria-label={m.admin_db_filter_node()} class="min-w-36">
					{nodeName ?? m.admin_db_all_nodes()}
				</Select.Trigger>
				<Select.Content>
					<Select.Item value="" label={m.admin_db_all_nodes()}>
						{m.admin_db_all_nodes()}
					</Select.Item>
					{#each dbNodes as node (node.id)}
						<Select.Item value={node.id} label={node.hostname}>
							<span class="font-mono text-[13px]">{node.hostname}</span>
							<span class="ml-auto text-xs text-gray-11">{node.pool}</span>
						</Select.Item>
					{/each}
				</Select.Content>
			</Select.Root>
			{#if shell.cloud}
				<Select.Root
					type="single"
					value={tier ?? ''}
					onValueChange={(value) => setFilter({ tier: value })}
				>
					<Select.Trigger size="sm" aria-label={m.admin_db_filter_tier()} class="min-w-28">
						{tier ? tierLabel(tier) : m.admin_db_all_tiers()}
					</Select.Trigger>
					<Select.Content>
						<Select.Item value="" label={m.admin_db_all_tiers()}>
							{m.admin_db_all_tiers()}
						</Select.Item>
						{#each DATABASE_TIERS as option (option)}
							<Select.Item value={option} label={tierLabel(option)}>
								{tierLabel(option)}
							</Select.Item>
						{/each}
					</Select.Content>
				</Select.Root>
			{/if}
			<Select.Root
				type="single"
				value={status ?? ''}
				onValueChange={(value) => setFilter({ status: value })}
			>
				<Select.Trigger size="sm" aria-label={m.admin_db_filter_status()} class="min-w-32">
					{status ? databaseStatusView(status).label : m.admin_db_all_statuses()}
				</Select.Trigger>
				<Select.Content>
					<Select.Item value="" label={m.admin_db_all_statuses()}>
						{m.admin_db_all_statuses()}
					</Select.Item>
					{#each DATABASE_STATUSES as option (option)}
						<Select.Item value={option} label={databaseStatusView(option).label}>
							{databaseStatusView(option).label}
						</Select.Item>
					{/each}
				</Select.Content>
			</Select.Root>
			{#if filtered}
				<Button variant="ghost" size="sm" href={to.adminDatabases()} data-sveltekit-replacestate>
					{m.audit_clear_filters()}
				</Button>
			{/if}
		{/snippet}
		{#if databases.isPending}
			<div class="px-5"><RowsSkeleton rows={6} columns={6} /></div>
		{:else if list.length === 0}
			<div class="px-5">
				<EmptyState
					icon="database"
					title={filtered ? m.admin_db_empty_filtered() : m.admin_db_empty()}
				/>
			</div>
		{:else}
			<div aria-busy={databases.isPlaceholderData}>
				<Table.Root
					more={{
						has: databases.hasNextPage,
						loading: databases.isFetchingNextPage,
						load: () => databases.fetchNextPage()
					}}
					class={IN_CARD}
				>
					<Table.Header>
						<Table.Row class="hover:bg-transparent">
							<Table.Head>{m.field_ref()}</Table.Head>
							<Table.Head>{m.field_workspace()}</Table.Head>
							<Table.Head class="hidden sm:table-cell">{m.field_status()}</Table.Head>
							{#if shell.cloud}
								<Table.Head class="hidden md:table-cell">{m.field_tier()}</Table.Head>
							{/if}
							<Table.Head class="hidden md:table-cell">{m.field_node()}</Table.Head>
							<Table.Head class="hidden lg:table-cell">{m.field_size()}</Table.Head>
							<Table.Head class="hidden lg:table-cell">{m.servers_col_memory()}</Table.Head>
							<Table.Head class="hidden text-right xl:table-cell">{m.db_last_active()}</Table.Head>
						</Table.Row>
					</Table.Header>
					<Table.Body>
						{#each list as db (db.id)}
							<Table.Row>
								<Table.Cell>
									<a
										href={to.adminDatabase(db.id)}
										class="font-mono text-[13px] font-medium hover:underline"
									>
										{db.ref}
									</a>
									<span class="block pt-0.5 text-sm sm:hidden">
										<StatusBadge view={databaseStatusView(db.status)} />
									</span>
								</Table.Cell>
								<Table.Cell class="max-w-64">
									<span class="block truncate" data-tooltip={db.workspace_name}>
										{db.workspace_name}
									</span>
									<span class="block truncate font-mono text-xs text-gray-11">
										{db.kind === 'workspace'
											? m.wsdb_title()
											: `${db.project_name ?? ''} / ${db.environment_name ?? ''}`}
									</span>
								</Table.Cell>
								<Table.Cell class="hidden sm:table-cell">
									<StatusBadge view={databaseStatusView(db.status)} />
								</Table.Cell>
								{#if shell.cloud}
									<Table.Cell class="hidden md:table-cell">{tierLabel(db.tier)}</Table.Cell>
								{/if}
								<Table.Cell class="hidden md:table-cell">
									{#if db.node_id && db.node_hostname}
										<a href={to.node(db.node_id)} class="font-mono text-[13px] hover:underline">
											{db.node_hostname}
										</a>
									{:else}
										<span class="text-gray-11">–</span>
									{/if}
								</Table.Cell>
								<Table.Cell class="hidden tabular-nums lg:table-cell">
									{db.size_bytes === null ? '–' : bytesOf(db.size_bytes, db.quota_bytes)}
								</Table.Cell>
								<Table.Cell class="hidden tabular-nums lg:table-cell">
									{bytes(db.memory_bytes)}
								</Table.Cell>
								<Table.Cell class="hidden text-right text-gray-11 xl:table-cell">
									{#if db.last_active_at}<RelativeTime iso={db.last_active_at} />{:else}–{/if}
								</Table.Cell>
							</Table.Row>
						{/each}
					</Table.Body>
				</Table.Root>
			</div>
		{/if}
	</Card>
{/if}
