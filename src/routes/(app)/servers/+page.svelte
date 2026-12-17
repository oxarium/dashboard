<script lang="ts">
	import Card from '#lib/components/common/Card.svelte';
	import EmptyState from '#lib/components/common/EmptyState.svelte';
	import PageHeader from '#lib/components/common/PageHeader.svelte';
	import QueryError from '#lib/components/common/QueryError.svelte';
	import RowsSkeleton from '#lib/components/common/RowsSkeleton.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Skeleton } from '#lib/components/ui/skeleton/index.js';
	import * as Table from '#lib/components/ui/table/index.js';
	import Meter from '#lib/features/fleet/Meter.svelte';
	import StatusBadge from '#lib/features/fleet/StatusBadge.svelte';
	import { overviewQuery, workloadsQuery } from '#lib/features/fleet/api.js';
	import { LIVE, live } from '#lib/features/fleet/live.js';
	import { healthView, unschedulableText } from '#lib/features/fleet/status.js';
	import { IN_CARD } from '#lib/components/data/table-in-card.js';
	import { bytesOf, coresOf } from '#lib/features/fleet/units.js';
	import { useShell } from '#lib/features/shell/context.svelte.js';
	import { formatNumber } from '#lib/i18n/format.js';
	import { m } from '#lib/paraglide/messages.js';
	import { to, withQuery } from '#lib/routes.js';
	import type { NodeHealth } from '#lib/api/types.js';
	import { createQuery } from '@tanstack/svelte-query';

	// Adding a server is the hosted cloud's: a self-hosted install is one server.
	const shell = useShell();
	const LINK =
		'rounded-sm text-[13px] text-gray-11 underline-offset-4 outline-none hover:text-foreground hover:underline focus-visible:ring-2 focus-visible:ring-ring';
	const overview = createQuery(() => overviewQuery());
	const unschedulable = $derived(overview.data?.workloads.unschedulable ?? 0);
	// Only needed to name the stuck workloads; polls with the overview, not faster.
	const workloads = createQuery(() => ({
		...workloadsQuery(),
		...live(LIVE.overview),
		enabled: unschedulable > 0
	}));
	const stuck = $derived((workloads.data ?? []).filter((w) => w.status.unschedulable_reason));

	// The states that have servers in them, worst first; a state with none is not shown.
	const FILL: Record<NodeHealth, string> = {
		down: 'bg-danger',
		suspect: 'bg-warning-solid',
		unknown: 'bg-gray-8',
		healthy: 'bg-success-solid'
	};
	const total = $derived(overview.data?.nodes.total);
	const parts = $derived(
		(['down', 'suspect', 'unknown', 'healthy'] as const)
			.map((health) => ({ health, value: overview.data?.nodes[health] ?? 0 }))
			.filter((part) => part.value > 0)
	);
</script>

<PageHeader title={m.nav_capacity()}>
	{#snippet actions()}
		{#if shell.cloud}<Button href={to.addServer()}>{m.servers_add()}</Button>{/if}
	{/snippet}
</PageHeader>

{#if overview.isError && !overview.data}
	<QueryError error={overview.error} retry={() => overview.refetch()} />
{:else if overview.data && overview.data.nodes.total === 0}
	<EmptyState icon="server" title={m.servers_empty()}>
		{#snippet action()}
			{#if shell.cloud}<Button href={to.addServer()}>{m.servers_add()}</Button>{/if}
		{/snippet}
	</EmptyState>
{:else}
	<div class="grid items-start gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(19rem,1fr)]">
		<div class="grid min-w-0 gap-6 lg:col-start-2 lg:row-start-1">
			<Card
				title={m.servers_total()}
				count={total === undefined ? undefined : formatNumber(total)}
				flush
			>
				{#snippet actions()}
					<a href={to.nodes()} class={LINK}>{m.servers_all()}</a>
				{/snippet}
				<div>
					<div class="px-5 pt-4 pb-3">
						{#if total === undefined}
							<Skeleton class="h-2 w-full" />
						{:else}
							<div
								class="flex h-2 gap-0.5 overflow-hidden rounded-full bg-gray-4"
								aria-hidden="true"
							>
								{#each parts as part (part.health)}
									<span class="h-full {FILL[part.health]}" style:flex-grow={part.value}></span>
								{/each}
							</div>
						{/if}
					</div>
					<ul class="rows">
						{#each parts as part (part.health)}
							<li class="row">
								<a
									href={withQuery(to.nodes(), { health: part.health })}
									data-row
									class="flex min-w-0 flex-1 items-center justify-between gap-4 self-stretch text-[13px] outline-none focus-visible:underline focus-visible:underline-offset-4"
								>
									<StatusBadge pill view={healthView(part.health)} />
									<span class="font-semibold tabular-nums">{formatNumber(part.value)}</span>
								</a>
							</li>
						{/each}
					</ul>
				</div>
			</Card>
		</div>

		<div class="grid min-w-0 gap-6 lg:col-start-1 lg:row-start-1">
			<Card
				title={m.servers_pools()}
				count={overview.data ? formatNumber(overview.data.pools.length) : undefined}
				flush
			>
				{#if unschedulable > 0}
					<div
						class="flex min-h-11 flex-wrap items-center gap-x-4 gap-y-1 border-b border-line bg-warning-subtle px-5 py-2 text-sm"
						role="status"
					>
						<p class="font-medium text-warning-text">
							{m.servers_unschedulable({ count: unschedulable })}
						</p>
						{#if stuck.length > 0}
							<ul class="grid basis-full gap-1">
								{#each stuck as workload (workload.id)}
									<li class="flex flex-wrap items-baseline gap-x-2">
										<a
											href={to.workload(workload.id)}
											class="font-mono font-medium hover:underline"
										>
											{workload.name}
										</a>
										<span class="min-w-0 text-gray-11">
											{unschedulableText(workload.status.unschedulable_reason ?? '', workload.pool)}
										</span>
										{#if shell.cloud}
											<a
												href={withQuery(to.addServer(), { pool: workload.pool })}
												class="ml-auto underline underline-offset-4 hover:no-underline"
											>
												{m.servers_add_to_pool({ pool: workload.pool })}
											</a>
										{/if}
									</li>
								{/each}
							</ul>
						{/if}
					</div>
				{/if}
				{#if overview.isPending}
					<div class="px-5"><RowsSkeleton rows={3} columns={5} /></div>
				{:else}
					<Table.Root class={IN_CARD}>
						<Table.Header>
							<Table.Row class="hover:bg-transparent">
								<Table.Head>{m.field_pool()}</Table.Head>
								<Table.Head class="text-right">{m.servers_col_nodes()}</Table.Head>
								<Table.Head class="hidden md:table-cell">{m.servers_col_cpu()}</Table.Head>
								<Table.Head class="hidden md:table-cell">{m.servers_col_memory()}</Table.Head>
								<Table.Head class="text-right">{m.servers_col_instances()}</Table.Head>
							</Table.Row>
						</Table.Header>
						<Table.Body>
							{#each overview.data?.pools ?? [] as pool (pool.pool)}
								<Table.Row>
									<Table.Cell>
										<a
											href={withQuery(to.nodes(), { pool: pool.pool })}
											class="font-mono text-[13px] font-medium hover:underline"
										>
											{pool.pool}
										</a>
									</Table.Cell>
									<Table.Cell class="text-right tabular-nums">
										{formatNumber(pool.nodes)}
									</Table.Cell>
									<Table.Cell class="hidden md:table-cell">
										<Meter
											value={pool.allocated.cpu_millis}
											max={pool.capacity.cpu_millis}
											text={coresOf(pool.allocated.cpu_millis, pool.capacity.cpu_millis)}
										/>
									</Table.Cell>
									<Table.Cell class="hidden md:table-cell">
										<Meter
											value={pool.allocated.memory_bytes}
											max={pool.capacity.memory_bytes}
											text={bytesOf(pool.allocated.memory_bytes, pool.capacity.memory_bytes)}
										/>
									</Table.Cell>
									<Table.Cell class="text-right tabular-nums">
										{formatNumber(pool.instances)}
									</Table.Cell>
								</Table.Row>
							{/each}
						</Table.Body>
					</Table.Root>
				{/if}
			</Card>
		</div>
	</div>
{/if}
