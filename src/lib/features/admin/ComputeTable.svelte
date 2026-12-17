<script lang="ts">
	import StatePill from '#lib/components/common/StatePill.svelte';
	import * as Table from '#lib/components/ui/table/index.js';
	import { IN_CARD } from '#lib/components/data/table-in-card.js';
	import { bytes, cores } from '#lib/features/fleet/units.js';
	import { m } from '#lib/paraglide/messages.js';
	import { to } from '#lib/routes.js';
	import type { AdminCompute } from './api';

	/** Services and databases with what they bought and the servers they run on (operators only). */
	let {
		rows,
		project = true,
		card = false
	}: { rows: AdminCompute[]; project?: boolean; card?: boolean } = $props();

	/** Alive in moss, broken in red, on its way in amber; idle or asleep is no state to colour. */
	function tone(status: string): 'ok' | 'waiting' | 'broken' | null {
		if (status === 'running' || status === 'ready') return 'ok';
		if (status === 'failed') return 'broken';
		if (status === 'idle' || status === 'sleeping') return null;
		return 'waiting';
	}

	const STATUS: Record<string, () => string> = {
		running: m.admin_status_running,
		idle: m.admin_status_idle
	};
</script>

<div class="overflow-x-auto">
	<!-- `card`: the table is the content of a `Card flush`. -->
	<Table.Root class={card ? IN_CARD : undefined}>
		<Table.Header>
			<Table.Row class="hover:bg-transparent">
				<Table.Head>{m.field_name()}</Table.Head>
				{#if project}<Table.Head>{m.field_project()}</Table.Head>{/if}
				<Table.Head class="hidden md:table-cell">{m.field_environment()}</Table.Head>
				<Table.Head>{m.admin_col_size()}</Table.Head>
				<Table.Head class="hidden text-right lg:table-cell">{m.servers_col_cpu()}</Table.Head>
				<Table.Head class="hidden text-right lg:table-cell">{m.servers_col_memory()}</Table.Head>
				<Table.Head>{m.field_status()}</Table.Head>
				<Table.Head>{m.admin_col_servers()}</Table.Head>
			</Table.Row>
		</Table.Header>
		<Table.Body>
			{#each rows as row (`${row.kind}:${row.id}:${row.environment?.id}`)}
				{@const t = tone(row.status)}
				{@const label = STATUS[row.status]?.() ?? row.status}
				<Table.Row>
					<Table.Cell class="max-w-56">
						<span class="block truncate font-medium">{row.name}</span>
						<span class="block text-xs text-gray-11">
							{row.kind === 'service' ? m.admin_kind_service() : m.admin_kind_database()}
						</span>
					</Table.Cell>
					{#if project}
						<Table.Cell class="max-w-56">
							{#if row.project}
								<a href={to.adminProject(row.project.id)} class="block truncate hover:underline">
									{row.project.name}
								</a>
							{:else}
								<span class="block truncate">{m.wsdb_title()}</span>
							{/if}
							<span class="block truncate text-xs text-gray-11">{row.workspace.name}</span>
						</Table.Cell>
					{/if}
					<Table.Cell class="hidden md:table-cell">{row.environment?.name ?? '–'}</Table.Cell>
					<Table.Cell>{row.size ?? '–'}</Table.Cell>
					<Table.Cell class="hidden text-right tabular-nums lg:table-cell">
						{row.cpu_millis === null ? '–' : cores(row.cpu_millis)}
					</Table.Cell>
					<Table.Cell class="hidden text-right tabular-nums lg:table-cell">
						{row.memory_bytes === null ? '–' : bytes(row.memory_bytes)}
					</Table.Cell>
					<Table.Cell>
						{#if t}<StatePill tone={t}>{label}</StatePill>{:else}<span class="text-gray-11">
								{label}
							</span>{/if}
					</Table.Cell>
					<Table.Cell>
						{#each row.instances as instance (instance.id)}
							<a
								href={to.node(instance.node.id)}
								class="block font-mono text-[13px] whitespace-nowrap hover:underline"
							>
								{instance.node.hostname}
							</a>
						{:else}
							<span class="text-gray-11">–</span>
						{/each}
					</Table.Cell>
				</Table.Row>
			{/each}
		</Table.Body>
	</Table.Root>
</div>
