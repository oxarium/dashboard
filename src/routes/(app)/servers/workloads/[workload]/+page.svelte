<script lang="ts">
	import { patient } from '#lib/patient.js';
	import { goto } from '$app/navigation';
	import { keys } from '#lib/api/keys.js';
	import { queryClient } from '#lib/api/query-client.js';
	import EmptyState from '#lib/components/common/EmptyState.svelte';
	import PageHeader from '#lib/components/common/PageHeader.svelte';
	import QueryError from '#lib/components/common/QueryError.svelte';
	import RelativeTime from '#lib/components/common/RelativeTime.svelte';
	import TypeToConfirm from '#lib/components/common/TypeToConfirm.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Skeleton } from '#lib/components/ui/skeleton/index.js';
	import InstancesTable from '#lib/features/fleet/InstancesTable.svelte';
	import ReplicaStepper from '#lib/features/fleet/ReplicaStepper.svelte';
	import WorkloadStatus from '#lib/features/fleet/WorkloadStatus.svelte';
	import { deleteWorkload, refreshFleet, workloadQuery } from '#lib/features/fleet/api.js';
	import { bytes, cores } from '#lib/features/fleet/units.js';
	import { useShell } from '#lib/features/shell/context.svelte.js';
	import { formatNumber } from '#lib/i18n/format.js';
	import { m } from '#lib/paraglide/messages.js';
	import { to, withQuery } from '#lib/routes.js';
	import { createQuery } from '@tanstack/svelte-query';
	import { toast } from 'svelte-sonner';
	import type { PageProps } from './$types';

	let { params }: PageProps = $props();
	// Adding a server is the hosted cloud's: a self-hosted install is one server.
	const shell = useShell();
	const workload = createQuery(() => workloadQuery(params.workload));
	const data = $derived(workload.data);
	const env = $derived(Object.entries(data?.spec.env ?? {}).sort(([a], [b]) => a.localeCompare(b)));

	const loadSheet = patient(() => import('#lib/features/fleet/WorkloadSheet.svelte'), true);
	let sheetWanted = $state(false);
	let sheetOpen = $state(false);

	let deleting = $state(false);
	async function remove(typed: string) {
		if (!data) return;
		await deleteWorkload(data.id, typed);
		toast.success(m.workload_deleted({ name: data.name }));
		queryClient.removeQueries({ queryKey: keys.workload(data.id) });
		void refreshFleet();
		await goto(to.workloads(), { replace: true });
	}
</script>

{#if workload.isPending}
	<div class="mb-5"><Skeleton class="h-7 w-48" /></div>
	<Skeleton class="h-44 rounded-xl" />
	<Skeleton class="mt-6 h-40 rounded-xl" />
{:else if workload.isError && !data}
	<PageHeader title={m.nav_workloads()} />
	<QueryError error={workload.error} retry={() => workload.refetch()} />
{:else if data}
	<PageHeader title={data.name}>
		{#snippet badge()}
			<WorkloadStatus workload={data} detail />
		{/snippet}
		{#snippet actions()}
			<Button
				variant="outline"
				onclick={() => {
					sheetWanted = true;
					sheetOpen = true;
				}}
				onpointerenter={() => void loadSheet()}
				onfocus={() => void loadSheet()}
			>
				{m.action_edit()}
			</Button>
			<Button variant="destructive" onclick={() => (deleting = true)}>{m.action_delete()}</Button>
		{/snippet}
	</PageHeader>

	{#if data.status.unschedulable_reason && shell.cloud}
		<p class="mb-6 text-sm">
			<a
				href={withQuery(to.addServer(), { pool: data.pool })}
				class="font-medium text-warning-text underline underline-offset-2 hover:no-underline"
			>
				{m.servers_add_to_pool({ pool: data.pool })}
			</a>
		</p>
	{/if}

	<section aria-labelledby="spec-heading">
		<h2 id="spec-heading" class="sr-only">{m.workload_spec()}</h2>
		<dl class="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-[8rem_1fr]">
			<dt class="text-gray-11">{m.field_replicas()}</dt>
			<dd class="flex items-center gap-3">
				<ReplicaStepper workload={data} />
				<span class="text-gray-11 tabular-nums">
					{m.workload_running_of({
						running: formatNumber(data.status.running),
						replicas: formatNumber(data.replicas)
					})}
				</span>
			</dd>
			<dt class="text-gray-11">{m.field_pool()}</dt>
			<dd class="font-mono text-[13px]">{data.pool}</dd>
			<dt class="text-gray-11">{m.field_image()}</dt>
			<dd class="font-mono text-[13px] break-all">{data.spec.image}</dd>
			{#if data.spec.command?.length}
				<dt class="text-gray-11">{m.field_command()}</dt>
				<dd class="font-mono text-[13px] break-all">{data.spec.command.join(' ')}</dd>
			{/if}
			{#if data.spec.args?.length}
				<dt class="text-gray-11">{m.field_args()}</dt>
				<dd class="font-mono text-[13px] break-all">{data.spec.args.join(' ')}</dd>
			{/if}
			<dt class="text-gray-11">{m.workload_resources()}</dt>
			<dd class="tabular-nums">
				{m.workload_resources_value({
					cpu: cores(data.spec.resources.cpu_millis),
					memory: bytes(data.spec.resources.memory_bytes)
				})}
			</dd>
			{#if data.spec.ports?.length}
				<dt class="text-gray-11">{m.field_ports()}</dt>
				<dd class="font-mono text-[13px]">
					{data.spec.ports.map((p) => `${p.name}:${p.container_port}`).join(', ')}
				</dd>
			{/if}
			<dt class="text-gray-11">{m.workload_health()}</dt>
			<dd class="font-mono text-[13px]">
				{data.spec.health ? `${data.spec.health.http_path} :${data.spec.health.port}` : '–'}
			</dd>
			<dt class="text-gray-11">{m.field_sandbox()}</dt>
			<dd>{data.spec.sandbox === 'gvisor' ? 'gVisor' : 'runc'}</dd>
			{#if env.length > 0}
				<dt class="text-gray-11">{m.field_env()}</dt>
				<dd>
					<ul class="grid gap-0.5 font-mono text-[12.5px]">
						{#each env as [key, value] (key)}
							<li class="break-all"><span class="text-gray-11">{key}=</span>{value}</li>
						{/each}
					</ul>
				</dd>
			{/if}
			<dt class="text-gray-11">{m.field_updated()}</dt>
			<dd><RelativeTime iso={data.updated_at} /></dd>
		</dl>
	</section>

	<section aria-labelledby="instances-heading" class="mt-8">
		<h2 id="instances-heading" class="mb-3 text-sm font-medium">
			{m.servers_col_instances()}
			<span class="ml-1 font-normal text-gray-11 tabular-nums">
				{formatNumber(data.instances.length)}
			</span>
		</h2>
		{#if data.instances.length === 0}
			<EmptyState title={m.workload_no_instances()} />
		{:else}
			<InstancesTable instances={data.instances} show="node" />
		{/if}
	</section>

	{#if sheetWanted}
		{#await loadSheet() then { default: WorkloadSheet }}
			<WorkloadSheet bind:open={sheetOpen} workload={data} />
		{/await}
	{/if}
	<TypeToConfirm
		bind:open={deleting}
		title={m.workload_delete_title({ name: data.name })}
		description={m.workload_delete_body()}
		name={data.name}
		confirmLabel={m.action_delete()}
		onConfirm={remove}
	/>
{/if}
