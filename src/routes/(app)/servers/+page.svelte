<script lang="ts">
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
	import { bytesOf, coresOf } from '#lib/features/fleet/units.js';
	import { formatNumber } from '#lib/i18n/format.js';
	import { m } from '#lib/paraglide/messages.js';
	import { to, withQuery } from '#lib/routes.js';
	import type { NodeHealth } from '#lib/api/types.js';
	import TriangleAlertIcon from '@lucide/svelte/icons/triangle-alert';
	import { createQuery } from '@tanstack/svelte-query';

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

<PageHeader title={m.nav_servers()}>
	{#snippet actions()}
		<Button href={to.addServer()}>{m.servers_add()}</Button>
	{/snippet}
</PageHeader>

{#if overview.isError && !overview.data}
	<QueryError error={overview.error} retry={() => overview.refetch()} />
{:else if overview.data && overview.data.nodes.total === 0}
	<EmptyState title={m.servers_empty()}>
		{#snippet action()}
			<Button href={to.addServer()}>{m.servers_add()}</Button>
		{/snippet}
	</EmptyState>
{:else}
	<section
		aria-label={m.servers_health()}
		class="mb-6 flex flex-wrap items-center gap-x-10 gap-y-4 card px-5 py-4"
	>
		<p class="grid gap-0.5">
			{#if total === undefined}
				<Skeleton class="h-9 w-12" />
			{:else}
				<a
					href={to.nodes()}
					class="w-fit rounded text-3xl leading-9 font-semibold tabular-nums underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
				>
					{formatNumber(total)}
				</a>
			{/if}
			<span class="text-sm text-gray-11">{m.servers_total()}</span>
		</p>
		<div class="grid min-w-56 flex-1 gap-2.5">
			<div class="flex h-2 gap-0.5 overflow-hidden rounded-full bg-gray-4" aria-hidden="true">
				{#each parts as part (part.health)}
					<span class="h-full {FILL[part.health]}" style:flex-grow={part.value}></span>
				{/each}
			</div>
			<ul class="flex min-h-5 flex-wrap gap-x-6 gap-y-1">
				{#each parts as part (part.health)}
					<li>
						<a
							href={withQuery(to.nodes(), { health: part.health })}
							class="flex items-center gap-1.5 rounded text-[13px] underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
						>
							<span class="font-semibold tabular-nums">{formatNumber(part.value)}</span>
							<StatusBadge view={healthView(part.health)} />
						</a>
					</li>
				{/each}
			</ul>
		</div>
	</section>

	{#if unschedulable > 0}
		<section
			aria-labelledby="unschedulable-heading"
			class="mb-6 rounded-xl border border-warning-line bg-warning-subtle px-4 py-3 text-sm"
		>
			<h2 id="unschedulable-heading" class="flex items-center gap-2 font-medium text-warning-text">
				<TriangleAlertIcon class="size-4 shrink-0" aria-hidden="true" />
				{m.servers_unschedulable({ count: unschedulable })}
			</h2>
			{#if stuck.length > 0}
				<ul class="mt-2 grid gap-1.5">
					{#each stuck as workload (workload.id)}
						<li class="flex flex-wrap items-baseline gap-x-2">
							<a href={to.workload(workload.id)} class="font-mono font-medium hover:underline">
								{workload.name}
							</a>
							<span class="text-gray-11">
								{unschedulableText(workload.status.unschedulable_reason ?? '', workload.pool)}
							</span>
							<a
								href={withQuery(to.addServer(), { pool: workload.pool })}
								class="ml-auto font-medium text-warning-text underline underline-offset-2 hover:no-underline"
							>
								{m.servers_add_to_pool({ pool: workload.pool })}
							</a>
						</li>
					{/each}
				</ul>
			{/if}
		</section>
	{/if}

	<section aria-labelledby="pools-heading">
		<h2 id="pools-heading" class="mb-3 text-base font-semibold">{m.servers_pools()}</h2>
		{#if overview.isPending}
			<RowsSkeleton rows={3} columns={5} />
		{:else}
			<div class="overflow-x-auto card">
				<Table.Root>
					<Table.Header>
						<Table.Row class="hover:bg-transparent">
							<Table.Head>{m.field_pool()}</Table.Head>
							<Table.Head class="text-right">{m.servers_col_nodes()}</Table.Head>
							<Table.Head>{m.servers_col_cpu()}</Table.Head>
							<Table.Head>{m.servers_col_memory()}</Table.Head>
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
								<Table.Cell class="text-right tabular-nums">{formatNumber(pool.nodes)}</Table.Cell>
								<Table.Cell>
									<Meter
										value={pool.allocated.cpu_millis}
										max={pool.capacity.cpu_millis}
										text={coresOf(pool.allocated.cpu_millis, pool.capacity.cpu_millis)}
									/>
								</Table.Cell>
								<Table.Cell>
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
			</div>
		{/if}
	</section>
{/if}
