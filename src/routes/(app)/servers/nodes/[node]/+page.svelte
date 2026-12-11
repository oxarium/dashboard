<script lang="ts">
	import { goto } from '$app/navigation';
	import { keys } from '#lib/api/keys.js';
	import { queryClient } from '#lib/api/query-client.js';
	import type { NodeDetail } from '#lib/api/types.js';
	import EmptyState from '#lib/components/common/EmptyState.svelte';
	import PageHeader from '#lib/components/common/PageHeader.svelte';
	import QueryError from '#lib/components/common/QueryError.svelte';
	import RelativeTime from '#lib/components/common/RelativeTime.svelte';
	import TypeToConfirm from '#lib/components/common/TypeToConfirm.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Skeleton } from '#lib/components/ui/skeleton/index.js';
	import InstancesTable from '#lib/features/fleet/InstancesTable.svelte';
	import Meter from '#lib/features/fleet/Meter.svelte';
	import StatusBadge from '#lib/features/fleet/StatusBadge.svelte';
	import {
		cordonNode,
		drainNode,
		nodeQuery,
		refreshFleet,
		removeNode,
		uncordonNode
	} from '#lib/features/fleet/api.js';
	import { hasCode } from '#lib/api/errors.js';
	import { actionFailed } from '#lib/features/fleet/feedback.js';
	import {
		drainProgress,
		healthView,
		nodeActions,
		removeBlocker,
		statusView
	} from '#lib/features/fleet/status.js';
	import { bytes, bytesOf, cores, coresOf } from '#lib/features/fleet/units.js';
	import { formatNumber } from '#lib/i18n/format.js';
	import { m } from '#lib/paraglide/messages.js';
	import { to } from '#lib/routes.js';
	import { adminDatabasesQuery } from '#lib/features/databases/api.js';
	import { databaseStatusView } from '#lib/features/databases/status.js';
	import { useShell } from '#lib/features/shell/context.svelte.js';
	import { createInfiniteQuery, createQuery } from '@tanstack/svelte-query';
	import { toast } from 'svelte-sonner';
	import type { PageProps } from './$types';

	let { params }: PageProps = $props();
	const shell = useShell();
	const node = createQuery(() => nodeQuery(params.node));
	const data = $derived(node.data);

	// Databases placed on this server (db pools only): their instances link to the database.
	const isDbNode = $derived(data?.pool === 'db-free' || data?.pool === 'db-paid');
	const databases = createInfiniteQuery(() => ({
		...adminDatabasesQuery({ nodeId: params.node }),
		enabled: shell.has('databases') && isDbNode
	}));
	const databaseList = $derived(databases.data?.pages.flatMap((p) => p.data) ?? []);
	// Postgres instances (`kind`) are looked up by instance id, or by database id.
	const databaseLookup = $derived(
		new Map(
			databaseList.flatMap((db) => [
				[db.id, db] as const,
				...(db.instance_id ? [[db.instance_id, db] as const] : [])
			])
		)
	);

	// Drain progress: instances left out of those there when the drain was first seen.
	const remaining = $derived(
		data?.instances.filter((i) => !['stopped', 'failed', 'lost'].includes(i.state)).length ?? 0
	);
	let drainStart = $state<number | null>(null);
	$effect(() => {
		if (data?.status !== 'draining') {
			drainStart = null;
			return;
		}
		if (drainStart === null || remaining > drainStart) drainStart = remaining;
	});
	const progress = $derived(data && drainStart !== null ? drainProgress(remaining, drainStart) : 0);

	let busy = $state<'cordon' | 'uncordon' | 'drain' | null>(null);
	async function act(
		kind: 'cordon' | 'uncordon' | 'drain',
		call: (id: string) => Promise<unknown>
	) {
		if (!data || busy) return;
		busy = kind;
		try {
			const updated = (await call(data.id)) as Partial<NodeDetail>;
			queryClient.setQueryData<NodeDetail>(keys.node(data.id), (old) =>
				old ? { ...old, ...updated, instances: old.instances } : old
			);
			toast.success(
				kind === 'cordon'
					? m.node_cordoned_toast({ hostname: data.hostname })
					: kind === 'drain'
						? m.node_draining_toast({ hostname: data.hostname })
						: m.node_uncordoned_toast({ hostname: data.hostname })
			);
			void refreshFleet();
		} catch (error) {
			// `409 conflict`: the state moved on (another operator, the drain finished); show it.
			actionFailed(error, { conflict: m.node_transition_conflict() });
			if (hasCode(error, 'conflict')) void refreshFleet();
		} finally {
			busy = null;
		}
	}

	let removing = $state(false);
	async function remove(typed: string) {
		if (!data) return;
		await removeNode(data.id, typed);
		toast.success(m.node_removed_toast({ hostname: data.hostname }));
		queryClient.removeQueries({ queryKey: keys.node(data.id) });
		void refreshFleet();
		await goto(to.nodes(), { replace: true });
	}

	const allowed = $derived(data ? nodeActions(data) : null);
	const blocker = $derived(data ? removeBlocker(data) : null);
	const labels = $derived(
		Object.entries(data?.labels ?? {}).sort(([a], [b]) => a.localeCompare(b))
	);
</script>

{#if node.isPending}
	<div class="mb-5 flex items-center gap-3"><Skeleton class="h-7 w-56" /></div>
	<div class="grid gap-6 md:grid-cols-2">
		<Skeleton class="h-40 rounded-xl" />
		<Skeleton class="h-40 rounded-xl" />
	</div>
	<Skeleton class="mt-6 h-48 rounded-xl" />
{:else if node.isError && !data}
	<PageHeader title={m.nav_nodes()} />
	<QueryError error={node.error} retry={() => node.refetch()} />
{:else if data}
	<PageHeader title={data.hostname}>
		{#snippet badge()}
			<span class="flex items-center gap-3">
				<StatusBadge view={statusView(data.status)} />
				<StatusBadge view={healthView(data.health)} />
			</span>
		{/snippet}
		{#snippet actions()}
			{#if allowed?.cordon}
				<Button
					variant="outline"
					disabled={busy !== null}
					onclick={() => act('cordon', cordonNode)}
				>
					{busy === 'cordon' ? m.state_working() : m.node_cordon()}
				</Button>
			{/if}
			{#if allowed?.uncordon}
				<Button
					variant="outline"
					disabled={busy !== null}
					onclick={() => act('uncordon', uncordonNode)}
				>
					{busy === 'uncordon'
						? m.state_working()
						: data.status === 'draining'
							? m.node_stop_drain()
							: m.node_uncordon()}
				</Button>
			{/if}
			{#if allowed?.drain}
				<Button disabled={busy !== null} onclick={() => act('drain', drainNode)}>
					{busy === 'drain' ? m.state_working() : m.node_drain()}
				</Button>
			{/if}
		{/snippet}
	</PageHeader>

	{#if data.drained && data.status !== 'removed'}
		<p
			class="mb-6 rounded-xl border border-success-text/30 bg-success-subtle px-4 py-3 text-sm text-success-text"
			role="status"
		>
			{m.node_drained()}
		</p>
	{:else if data.status === 'draining'}
		<div class="mb-6 grid gap-2 rounded-xl border bg-surface px-4 py-3" role="status">
			<p class="text-sm">
				{m.node_drain_progress({ count: remaining })}
			</p>
			<div
				class="h-1.5 overflow-hidden rounded-full bg-gray-4"
				role="progressbar"
				aria-label={m.node_drain_progress_label()}
				aria-valuemin={0}
				aria-valuemax={100}
				aria-valuenow={progress}
			>
				<div
					class="h-full rounded-full bg-accent-9 transition-[width] motion-reduce:transition-none"
					style:width="{progress}%"
				></div>
			</div>
		</div>
	{/if}

	<div class="grid gap-6 md:grid-cols-2">
		<section aria-labelledby="resources-heading" class="rounded-xl border bg-surface p-4">
			<h2 id="resources-heading" class="mb-3 text-sm font-semibold">{m.node_resources()}</h2>
			<dl class="grid gap-3 text-sm">
				<div class="grid grid-cols-[6rem_1fr] items-start gap-3">
					<dt class="text-gray-11">{m.servers_col_cpu()}</dt>
					<dd class="grid gap-1">
						<Meter
							value={data.allocated.cpu_millis}
							max={data.capacity.cpu_millis}
							text={m.node_allocated({
								value: coresOf(data.allocated.cpu_millis, data.capacity.cpu_millis)
							})}
						/>
						{#if data.usage}
							<span class="text-xs text-gray-11 tabular-nums">
								{m.node_used({ value: cores(data.usage.cpu_millis_used) })} · {m.node_load({
									value: formatNumber(data.usage.load1)
								})}
							</span>
						{/if}
					</dd>
				</div>
				<div class="grid grid-cols-[6rem_1fr] items-start gap-3">
					<dt class="text-gray-11">{m.servers_col_memory()}</dt>
					<dd class="grid gap-1">
						<Meter
							value={data.allocated.memory_bytes}
							max={data.capacity.memory_bytes}
							text={m.node_allocated({
								value: bytesOf(data.allocated.memory_bytes, data.capacity.memory_bytes)
							})}
						/>
						{#if data.usage}
							<span class="text-xs text-gray-11 tabular-nums">
								{m.node_used({ value: bytes(data.usage.memory_bytes_used) })}
							</span>
						{/if}
					</dd>
				</div>
				<div class="grid grid-cols-[6rem_1fr] items-start gap-3">
					<dt class="text-gray-11">{m.servers_col_disk()}</dt>
					<dd>
						{#if data.usage}
							<Meter
								value={data.usage.disk_bytes_used}
								max={data.capacity.disk_bytes}
								text={m.node_used({
									value: bytesOf(data.usage.disk_bytes_used, data.capacity.disk_bytes)
								})}
							/>
						{:else}
							<span class="tabular-nums">{bytes(data.capacity.disk_bytes)}</span>
						{/if}
					</dd>
				</div>
			</dl>
		</section>

		<section aria-labelledby="details-heading" class="rounded-xl border bg-surface p-4">
			<h2 id="details-heading" class="mb-3 text-sm font-semibold">{m.node_details()}</h2>
			<dl class="grid grid-cols-[8.5rem_1fr] gap-x-3 gap-y-2 text-sm">
				<dt class="text-gray-11">{m.field_pool()}</dt>
				<dd class="font-mono text-[13px]">{data.pool}</dd>
				<dt class="text-gray-11">{m.node_overlay_address()}</dt>
				<dd class="font-mono text-[13px] break-all">{data.overlay_address}</dd>
				<dt class="text-gray-11">{m.node_instance_subnet()}</dt>
				<dd class="font-mono text-[13px] break-all">{data.instance_subnet}</dd>
				<dt class="text-gray-11">{m.node_advertise_address()}</dt>
				<dd class="font-mono text-[13px] break-all">{data.advertise_address ?? '–'}</dd>
				<dt class="text-gray-11">{m.servers_col_agent()}</dt>
				<dd class="font-mono text-[13px]">
					{data.agent_version ?? '–'}{data.arch ? ` · ${data.arch}` : ''}
				</dd>
				<dt class="text-gray-11">{m.servers_col_last_seen()}</dt>
				<dd>
					{#if data.last_report_at}<RelativeTime
							iso={data.last_report_at}
						/>{:else}{m.servers_never_reported()}{/if}
				</dd>
				<dt class="text-gray-11">{m.field_joined()}</dt>
				<dd><RelativeTime iso={data.joined_at} /></dd>
			</dl>
			<h3 class="mt-4 mb-2 text-sm font-semibold">{m.node_labels()}</h3>
			{#if labels.length === 0}
				<p class="text-sm text-gray-11">–</p>
			{:else}
				<ul class="flex flex-wrap gap-1">
					{#each labels as [key, value] (key)}
						<li
							class="rounded border bg-gray-2 px-1.5 font-mono text-[11.5px] leading-5 text-gray-11"
						>
							{key}={value}
						</li>
					{/each}
				</ul>
			{/if}
		</section>
	</div>

	<section aria-labelledby="instances-heading" class="mt-8">
		<h2 id="instances-heading" class="mb-3 text-base font-semibold">
			{m.servers_col_instances()}
			<span class="ml-1 font-normal text-gray-11 tabular-nums">
				{formatNumber(data.instances.length)}
			</span>
		</h2>
		{#if data.instances.length === 0}
			<EmptyState title={m.node_no_instances()} />
		{:else}
			<InstancesTable instances={data.instances} show="workload" databases={databaseLookup} />
		{/if}
	</section>

	{#if shell.has('databases') && isDbNode}
		<section aria-labelledby="databases-heading" class="mt-8">
			<h2 id="databases-heading" class="mb-3 text-base font-semibold">
				{m.nav_databases()}
				<span class="ml-1 font-normal text-gray-11 tabular-nums">
					{formatNumber(databaseList.length)}
				</span>
			</h2>
			{#if databases.isPending}
				<Skeleton class="h-24 rounded-xl" />
			{:else if databases.isError}
				<QueryError error={databases.error} retry={() => databases.refetch()} />
			{:else if databaseList.length === 0}
				<EmptyState title={m.node_no_databases()} />
			{:else}
				<ul
					class="divide-y overflow-hidden rounded-xl border bg-surface"
					data-testid="node-databases"
				>
					{#each databaseList as db (db.id)}
						<li class="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-2 text-sm">
							<a
								href={to.adminDatabase(db.id)}
								class="font-mono text-[13px] font-medium hover:underline"
							>
								{db.ref}
							</a>
							<StatusBadge view={databaseStatusView(db.status)} />
							<span class="min-w-0 truncate text-gray-11">
								{db.workspace_name}{db.environment_name ? ` / ${db.environment_name}` : ''}
							</span>
							<span class="ml-auto text-gray-11 tabular-nums">{bytes(db.memory_bytes)}</span>
						</li>
					{/each}
				</ul>
			{/if}
		</section>
	{/if}

	{#if data.status !== 'removed'}
		<section
			aria-labelledby="remove-heading"
			class="mt-8 flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl border px-4 py-3"
		>
			<div class="grid gap-0.5">
				<h2 id="remove-heading" class="text-sm font-semibold">{m.node_remove()}</h2>
				<p class="text-sm text-gray-11" id="remove-reason">
					{blocker ?? m.node_remove_ready()}
				</p>
			</div>
			<Button
				variant="destructive"
				class="ml-auto"
				disabled={blocker !== null}
				aria-describedby="remove-reason"
				onclick={() => (removing = true)}
			>
				{m.node_remove()}
			</Button>
		</section>
		<TypeToConfirm
			bind:open={removing}
			title={m.node_remove_title({ hostname: data.hostname })}
			description={data.drained ? m.node_remove_body() : m.node_remove_body_down()}
			name={data.hostname}
			confirmLabel={m.node_remove()}
			onConfirm={remove}
		/>
	{/if}
{/if}
