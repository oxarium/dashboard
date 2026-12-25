<script lang="ts">
	import { patient } from '#lib/patient.js';
	import type { SystemWorkload } from '#lib/api/types.js';
	import Card from '#lib/components/common/Card.svelte';
	import EmptyState from '#lib/components/common/EmptyState.svelte';
	import PageHeader from '#lib/components/common/PageHeader.svelte';
	import QueryError from '#lib/components/common/QueryError.svelte';
	import RowsSkeleton from '#lib/components/common/RowsSkeleton.svelte';
	import TypeToConfirm from '#lib/components/common/TypeToConfirm.svelte';
	import { consumeQueryFlag } from '#lib/components/common/useQueryFlag.svelte.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Table from '#lib/components/ui/table/index.js';
	import ReplicaStepper from '#lib/features/fleet/ReplicaStepper.svelte';
	import WorkloadStatus from '#lib/features/fleet/WorkloadStatus.svelte';
	import { IN_CARD } from '#lib/components/data/table-in-card.js';
	import { deleteWorkload, refreshFleet, workloadsQuery } from '#lib/features/fleet/api.js';
	import { formatNumber } from '#lib/i18n/format.js';
	import { m } from '#lib/paraglide/messages.js';
	import { to } from '#lib/routes.js';
	import { createQuery } from '@tanstack/svelte-query';
	import { toast } from 'svelte-sonner';

	const workloads = createQuery(() => workloadsQuery());
	const list = $derived(workloads.data ?? []);

	// The sheet loads on first use (or on hover/focus of its button).
	const loadSheet = patient(() => import('#lib/features/fleet/WorkloadSheet.svelte'), true);
	let sheetWanted = $state(false);
	let sheetOpen = $state(false);
	let editing = $state<SystemWorkload | null>(null);
	function openSheet(workload: SystemWorkload | null) {
		editing = workload;
		sheetWanted = true;
		sheetOpen = true;
	}
	consumeQueryFlag('create', () => openSheet(null));

	let deleting = $state<SystemWorkload | null>(null);
	let deleteOpen = $state(false);
	async function remove(typed: string) {
		const workload = deleting;
		if (!workload) return;
		await deleteWorkload(workload.id, typed);
		toast.success(m.workload_deleted({ name: workload.name }));
		void refreshFleet();
	}
</script>

<PageHeader title={m.nav_workloads()}>
	{#snippet actions()}
		<Button
			onclick={() => openSheet(null)}
			onpointerenter={() => void loadSheet()}
			onfocus={() => void loadSheet()}
		>
			{m.workload_create()}
		</Button>
	{/snippet}
</PageHeader>

{#if workloads.isError && !workloads.data}
	<QueryError error={workloads.error} retry={() => workloads.refetch()} />
{:else}
	<Card
		title={m.nav_workloads()}
		count={workloads.data ? formatNumber(list.length) : undefined}
		flush
	>
		{#if workloads.isPending}
			<div class="px-5"><RowsSkeleton rows={4} columns={5} /></div>
		{:else if list.length === 0}
			<div class="px-5">
				<EmptyState icon="container" title={m.workloads_empty()}>
					{#snippet action()}
						<Button onclick={() => openSheet(null)} onpointerenter={() => void loadSheet()}>
							{m.workload_create()}
						</Button>
					{/snippet}
				</EmptyState>
			</div>
		{:else}
			<Table.Root class={IN_CARD}>
				<Table.Header>
					<Table.Row class="hover:bg-transparent">
						<Table.Head>{m.field_name()}</Table.Head>
						<Table.Head class="hidden sm:table-cell">{m.field_pool()}</Table.Head>
						<Table.Head class="hidden sm:table-cell">{m.field_replicas()}</Table.Head>
						<Table.Head class="hidden text-right md:table-cell">
							{m.workload_col_running()}
						</Table.Head>
						<Table.Head class="hidden sm:table-cell">{m.field_status()}</Table.Head>
						<Table.Head class="sm:w-36">
							<span class="sr-only">{m.field_actions()}</span>
						</Table.Head>
					</Table.Row>
				</Table.Header>
				<Table.Body>
					{#each list as workload (workload.id)}
						<Table.Row>
							<!-- On a phone it takes the room that the actions leave, and state and replicas with it. -->
							<Table.Cell class="max-sm:w-full max-sm:max-w-0">
								<div class="grid leading-tight sm:min-w-36">
									<a
										href={to.workload(workload.id)}
										class="truncate font-mono text-[13px] font-medium hover:underline"
									>
										{workload.name}
									</a>
									<span
										class="max-w-56 truncate font-mono text-[12px] text-gray-11"
										data-tooltip={workload.spec.image}
									>
										{workload.spec.image}
									</span>
									<span class="grid justify-items-start gap-1 pt-1.5 sm:hidden">
										<WorkloadStatus {workload} />
										<ReplicaStepper {workload} />
									</span>
								</div>
							</Table.Cell>
							<Table.Cell class="hidden font-mono text-[13px] sm:table-cell">
								{workload.pool}
							</Table.Cell>
							<Table.Cell class="hidden sm:table-cell"><ReplicaStepper {workload} /></Table.Cell>
							<Table.Cell class="hidden text-right tabular-nums md:table-cell">
								{formatNumber(workload.status.running)}/{formatNumber(workload.replicas)}
							</Table.Cell>
							<Table.Cell class="hidden sm:table-cell"><WorkloadStatus {workload} /></Table.Cell>
							<Table.Cell class="text-right max-sm:*:ml-auto max-sm:*:flex">
								<Button
									variant="ghost"
									size="sm"
									onclick={() => openSheet(workload)}
									onpointerenter={() => void loadSheet()}
									onfocus={() => void loadSheet()}
								>
									{m.action_edit()}<span class="sr-only"> {workload.name}</span>
								</Button>
								<Button
									variant="ghost"
									size="sm"
									class="text-danger-text"
									onclick={() => {
										deleting = workload;
										deleteOpen = true;
									}}
								>
									{m.action_delete()}<span class="sr-only"> {workload.name}</span>
								</Button>
							</Table.Cell>
						</Table.Row>
					{/each}
				</Table.Body>
			</Table.Root>
		{/if}
	</Card>
{/if}

{#if sheetWanted}
	{#await loadSheet() then { default: WorkloadSheet }}
		<WorkloadSheet bind:open={sheetOpen} workload={editing} />
	{/await}
{/if}
<TypeToConfirm
	bind:open={deleteOpen}
	title={m.workload_delete_title({ name: deleting?.name ?? '' })}
	description={m.workload_delete_body()}
	name={deleting?.name ?? ''}
	confirmLabel={m.action_delete()}
	onConfirm={remove}
/>
