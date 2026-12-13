<script lang="ts">
	import { queryClient } from '#lib/api/query-client.js';
	import type { Database } from '#lib/api/types.js';
	import ConfirmDialog from '#lib/components/common/ConfirmDialog.svelte';
	import RelativeTime from '#lib/components/common/RelativeTime.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { useShell } from '#lib/features/shell/context.svelte.js';
	import { dateTime } from '#lib/i18n/format.js';
	import { m } from '#lib/paraglide/messages.js';
	import CalendarClockIcon from '@lucide/svelte/icons/calendar-clock';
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
		class: className = ''
	}: {
		db: Pick<Database, 'id' | 'project_id' | 'workspace_id' | 'maintenance'>;
		class?: string;
	} = $props();

	const shell = useShell();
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
	<section
		class="flex flex-wrap items-start gap-3 rounded-xl border border-warning-line bg-warning-subtle px-4 py-3 {className}"
		aria-labelledby="planned-{db.id}"
		data-testid="planned-maintenance"
	>
		<CalendarClockIcon class="mt-0.5 size-4 shrink-0 text-warning-text" aria-hidden="true" />
		<div class="grid min-w-0 flex-1 gap-1 text-sm">
			<h2 id="planned-{db.id}" class="flex flex-wrap items-center gap-2 font-medium">
				{plannedTitle(work)}
				{#if work.urgent}
					<span class="rounded-md bg-danger-subtle px-1.5 text-xs text-danger-text">
						{m.db_planned_urgent()}
					</span>
				{/if}
			</h2>
			<p class="text-warning-text">
				{#if work.started}
					{m.db_planned_running()}
				{:else}
					{m.db_planned_starts({ when: dateTime(work.starts_at) })}
					(<RelativeTime iso={work.starts_at} />)
				{/if}
			</p>
			<p class="text-gray-11">{plannedEffect(work)}</p>
			{#if work.reason}
				<p class="text-gray-11">{m.db_planned_reason({ reason: plannedReason(work) })}</p>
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
		title={m.db_planned_cancel_title({ what: plannedTitle(work) })}
		description={m.db_planned_cancel_body()}
		confirmLabel={m.db_planned_cancel()}
		tone="default"
		onConfirm={cancel}
	/>
{/if}
