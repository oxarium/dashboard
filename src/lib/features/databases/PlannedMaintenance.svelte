<script lang="ts">
	import { queryClient } from '#lib/api/query-client.js';
	import type { Database } from '#lib/api/types.js';
	import ConfirmDialog from '#lib/components/common/ConfirmDialog.svelte';
	import RelativeTime from '#lib/components/common/RelativeTime.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { useShell } from '#lib/features/shell/context.svelte.js';
	import { dateTime } from '#lib/i18n/format.js';
	import { m } from '#lib/paraglide/messages.js';
	import { toast } from 'svelte-sonner';
	import { cancelMaintenance, refreshDatabase } from './api';
	import { dbKeys } from './keys';
	import { plannedEffect, plannedReason, plannedTitle } from './maintenance';

	/**
	 * Planned work on a database (#35): what, when, what its users notice. Operators can cancel
	 * work that has not started.
	 */
	let {
		db,
		operator = false,
		class: className = ''
	}: {
		db: Pick<Database, 'id' | 'project_id' | 'workspace_id' | 'maintenance'>;
		/** On the operator's own page: the servers are named. */
		operator?: boolean;
		class?: string;
	} = $props();

	const shell = useShell();
	// A customer of the hosted edition does not run the servers; an operator's page names them.
	const hosted = $derived(shell.cloud && !operator);
	const work = $derived(db.maintenance);
	let cancelOpen = $state(false);

	async function cancel() {
		const updated = await cancelMaintenance(db.id);
		queryClient.setQueryData(dbKeys.adminDatabase(db.id), updated);
		toast.success(m.db_planned_canceled());
		await refreshDatabase(db);
	}
</script>

{#if work}
	<!-- A card of its own, tinted while it waits: what will happen to this database and when. -->
	<section
		class={[
			'flex flex-wrap items-start gap-3 rounded-lg border px-5 py-4 shadow-(--elev-sm)',
			work.urgent ? 'border-red/50 bg-danger-subtle' : 'border-line bg-warning-subtle',
			className
		]}
		data-card
		aria-labelledby="planned-{db.id}"
		data-testid="planned-maintenance"
	>
		<div class="grid min-w-0 flex-1 basis-64 gap-1 text-sm">
			<h2 id="planned-{db.id}" class="flex flex-wrap items-center gap-2 text-[15px] font-semibold">
				{plannedTitle(work, hosted)}
				{#if work.urgent}
					<span class="font-normal text-danger-text">
						{m.db_planned_urgent()}
					</span>
				{/if}
			</h2>
			<p>
				{#if work.started}
					{m.db_planned_running()}
				{:else}
					{m.db_planned_starts({ when: dateTime(work.starts_at) })}
					(<RelativeTime iso={work.starts_at} />)
				{/if}
			</p>
			<p class="text-gray-11">{plannedEffect(work, hosted)}</p>
			{#if work.reason}
				<p class="text-gray-11">{m.db_planned_reason({ reason: plannedReason(work, hosted) })}</p>
			{/if}
		</div>
		{#if shell.operator && !work.started}
			<Button variant="outline" size="sm" onclick={() => (cancelOpen = true)}>
				{m.db_planned_cancel()}
			</Button>
		{/if}
	</section>

	<ConfirmDialog
		bind:open={cancelOpen}
		title={m.db_planned_cancel_title({ what: plannedTitle(work, hosted) })}
		description={m.db_planned_cancel_body()}
		confirmLabel={m.db_planned_cancel()}
		tone="default"
		onConfirm={cancel}
	/>
{/if}
