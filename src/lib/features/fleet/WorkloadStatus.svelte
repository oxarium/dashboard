<script lang="ts">
	import type { SystemWorkload } from '#lib/api/types.js';
	import { m } from '#lib/paraglide/messages.js';
	import StatusBadge from './StatusBadge.svelte';
	import { unschedulableText, type StatusView } from './status';

	/** Running vs wanted, and why it cannot be placed when that is the case. */
	let { workload, detail = false }: { workload: SystemWorkload; detail?: boolean } = $props();

	const view = $derived.by<StatusView>(() => {
		const { running } = workload.status;
		if (workload.status.unschedulable_reason)
			return { label: m.workload_unschedulable(), tone: 'warning' };
		if (workload.replicas === 0) return { label: m.workload_stopped(), tone: 'neutral' };
		if (running >= workload.replicas) return { label: m.workload_running(), tone: 'success' };
		return { label: m.workload_starting(), tone: 'progress' };
	});
</script>

<span class="grid gap-0.5">
	<StatusBadge {view} class="max-sm:whitespace-normal" />
	{#if workload.status.unschedulable_reason}
		{@const reason = unschedulableText(workload.status.unschedulable_reason, workload.pool)}
		<span
			class="text-xs text-warning-text {detail ? '' : 'max-w-72 truncate'}"
			data-tooltip={detail ? undefined : reason}
		>
			{reason}
		</span>
	{/if}
</span>
