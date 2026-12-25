<script lang="ts">
	import type { Instance } from '#lib/api/types.js';
	import RelativeTime from '#lib/components/common/RelativeTime.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Table from '#lib/components/ui/table/index.js';
	import { formatNumber } from '#lib/i18n/format.js';
	import { m } from '#lib/paraglide/messages.js';
	import { to } from '#lib/routes.js';
	import { SvelteSet } from 'svelte/reactivity';
	import { toast } from 'svelte-sonner';
	import StatusBadge from './StatusBadge.svelte';
	import { refreshFleet, restartInstance } from './api';
	import { actionFailed } from './feedback';
	import { instanceView } from './status';

	/**
	 * Instances of a node (shows the workload) or of a workload (shows the node). Database
	 * instances (`kind: postgres`) have no workload page: they link to their database when
	 * `databases` knows it (keyed by instance id or database id).
	 */
	let {
		instances,
		show,
		databases
	}: {
		instances: Instance[];
		show: 'workload' | 'node';
		databases?: ReadonlyMap<string, { id: string; ref: string }>;
	} = $props();

	const NAME = 'block truncate font-mono text-[13px] font-medium';

	const restarting = new SvelteSet<string>();

	async function restart(instance: Instance) {
		restarting.add(instance.id);
		try {
			await restartInstance(instance.id);
			toast.success(m.instance_restart_requested({ name: instance.workload_name }));
			void refreshFleet();
		} catch (error) {
			actionFailed(error);
		} finally {
			restarting.delete(instance.id);
		}
	}
</script>

{#snippet state(instance: Instance)}
	<span class="grid gap-0.5">
		<StatusBadge view={instanceView(instance.state)} />
		{#if instance.message}
			<span class="max-w-64 truncate text-xs text-gray-11" data-tooltip={instance.message}>
				{instance.message}
			</span>
		{/if}
	</span>
{/snippet}

<div class="overflow-x-auto">
	<Table.Root>
		<Table.Header>
			<Table.Row class="hover:bg-transparent">
				<Table.Head>{show === 'workload' ? m.field_workload() : m.field_node()}</Table.Head>
				<Table.Head class="hidden sm:table-cell">{m.field_state()}</Table.Head>
				<Table.Head class="hidden sm:table-cell">{m.field_address()}</Table.Head>
				<Table.Head class="hidden text-right md:table-cell">{m.field_restarts()}</Table.Head>
				<Table.Head class="hidden text-right md:table-cell">{m.field_started()}</Table.Head>
				<Table.Head class="sm:w-28"><span class="sr-only">{m.field_actions()}</span></Table.Head>
			</Table.Row>
		</Table.Header>
		<Table.Body>
			{#each instances as instance (instance.id)}
				<Table.Row>
					<!-- On a phone it takes the room that the action leaves, and the state with it. -->
					<Table.Cell class="max-sm:w-full max-sm:max-w-0">
						{@const database =
							instance.kind === 'postgres'
								? (databases?.get(instance.id) ??
									(instance.workload_id ? databases?.get(instance.workload_id) : undefined))
								: undefined}
						{#if show === 'workload' && database}
							<a href={to.adminDatabase(database.id)} class="{NAME} hover:underline">
								{instance.workload_name}
								<span class="ml-1 font-normal text-gray-11">{database.ref}</span>
							</a>
						{:else if show === 'workload' && instance.workload_id}
							<a href={to.workload(instance.workload_id)} class="{NAME} hover:underline">
								{instance.workload_name}
							</a>
						{:else if show === 'workload'}
							<span class={NAME}>{instance.workload_name}</span>
						{:else}
							<a href={to.node(instance.node_id)} class="{NAME} hover:underline">
								{instance.node_hostname}
							</a>
						{/if}
						<span class="block pt-0.5 sm:hidden">{@render state(instance)}</span>
					</Table.Cell>
					<Table.Cell class="hidden sm:table-cell">{@render state(instance)}</Table.Cell>
					<Table.Cell class="hidden font-mono text-[12.5px] text-gray-11 sm:table-cell">
						{instance.address ?? '–'}
					</Table.Cell>
					<Table.Cell class="hidden text-right tabular-nums md:table-cell">
						{formatNumber(instance.restarts)}
					</Table.Cell>
					<Table.Cell class="hidden text-right text-gray-11 md:table-cell">
						{#if instance.started_at}<RelativeTime iso={instance.started_at} />{:else}–{/if}
					</Table.Cell>
					<Table.Cell class="text-right">
						{#if instance.state === 'running' || instance.state === 'failed'}
							<Button
								variant="ghost"
								size="sm"
								disabled={restarting.has(instance.id)}
								onclick={() => restart(instance)}
							>
								{restarting.has(instance.id) ? m.state_working() : m.instance_restart()}
								<span class="sr-only">
									{show === 'workload' ? instance.workload_name : instance.node_hostname}
								</span>
							</Button>
						{/if}
					</Table.Cell>
				</Table.Row>
			{/each}
		</Table.Body>
	</Table.Root>
</div>
