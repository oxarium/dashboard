<script lang="ts">
	import type { FleetNode } from '#lib/api/types.js';
	import RelativeTime from '#lib/components/common/RelativeTime.svelte';
	import * as Table from '#lib/components/ui/table/index.js';
	import { m } from '#lib/paraglide/messages.js';
	import { to } from '#lib/routes.js';
	import Meter from './Meter.svelte';
	import StatusBadge from './StatusBadge.svelte';
	import { healthView, statusView } from './status';
	import { bytesOf, coresOf } from './units';

	let { node }: { node: FleetNode } = $props();
</script>

<Table.Row class={node.status === 'removed' ? 'text-gray-11' : ''}>
	<Table.Cell>
		<a href={to.node(node.id)} class="font-mono text-[13px] font-medium hover:underline">
			{node.hostname}
		</a>
	</Table.Cell>
	<Table.Cell class="hidden font-mono text-[13px] sm:table-cell">{node.pool}</Table.Cell>
	<Table.Cell><StatusBadge view={statusView(node.status)} /></Table.Cell>
	<Table.Cell><StatusBadge view={healthView(node.health)} /></Table.Cell>
	<Table.Cell class="hidden lg:table-cell">
		<Meter
			value={node.allocated.cpu_millis}
			max={node.capacity.cpu_millis}
			text={coresOf(node.allocated.cpu_millis, node.capacity.cpu_millis)}
		/>
	</Table.Cell>
	<Table.Cell class="hidden lg:table-cell">
		<Meter
			value={node.allocated.memory_bytes}
			max={node.capacity.memory_bytes}
			text={bytesOf(node.allocated.memory_bytes, node.capacity.memory_bytes)}
		/>
	</Table.Cell>
	<Table.Cell class="hidden font-mono text-[12.5px] text-gray-11 xl:table-cell">
		{node.agent_version ?? '–'}
	</Table.Cell>
	<Table.Cell class="hidden text-right text-gray-11 md:table-cell">
		{#if node.last_report_at}
			<RelativeTime iso={node.last_report_at} />
		{:else}
			{m.servers_never_reported()}
		{/if}
	</Table.Cell>
</Table.Row>
