<script lang="ts">
	import ConfirmDialog from '#lib/components/common/ConfirmDialog.svelte';
	import RelativeTime from '#lib/components/common/RelativeTime.svelte';
	import { toastFailure } from '#lib/components/common/failure-toast.js';
	import { now } from '#lib/components/common/now.svelte.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { cancelDeployment } from '#lib/features/compute/api.js';
	import StatusBadge from '#lib/features/fleet/StatusBadge.svelte';
	import { m } from '#lib/paraglide/messages.js';
	import { toast } from 'svelte-sonner';
	import {
		problemText,
		restoreText,
		restoreUnderWay,
		undoRestore,
		type AppBackups
	} from './backups';

	/**
	 * The app's last restore, as the first line of a card: how far it is, that it failed, or, for a
	 * day, the way back. Nothing when there is nothing to say.
	 */
	let {
		projectId,
		name,
		backups,
		lost = false,
		may,
		onchange
	}: {
		projectId: string;
		name: string;
		backups: AppBackups;
		/** Its disks are gone with their server, and those from before the restore with them. */
		lost?: boolean;
		/** Whoever sees this may restore. */
		may: boolean;
		onchange: () => unknown;
	} = $props();

	const DAY = 24 * 60 * 60_000;
	const last = $derived(backups.restore);
	const moving = $derived(restoreUnderWay(backups));
	const failed = $derived(
		last?.state === 'failed' &&
			last.problem !== 'canceled' &&
			now.current - Date.parse(last.finished_at ?? last.created_at) < DAY
			? last
			: null
	);
	const undoable = $derived(
		!moving && !lost && backups.undo_until !== null && Date.parse(backups.undo_until) > now.current
	);

	let canceling = $state(false);
	async function cancel(deploymentId: string) {
		canceling = true;
		try {
			await cancelDeployment(deploymentId);
			toast.success(m.app_restore_canceled());
		} catch (error) {
			toastFailure(error);
		} finally {
			canceling = false;
		}
		await onchange();
	}

	let going = $state(false);
	async function undo() {
		if (!(await undoRestore(projectId))) toast.info(m.db_change_pending());
		await onchange();
	}

	const ROW =
		'flex min-h-12 flex-wrap items-center gap-x-3 gap-y-1 border-b border-line px-5 py-2.5 text-sm';
</script>

{#if moving}
	<div class={ROW} data-testid="app-restore" aria-live="polite">
		<StatusBadge
			view={{
				label: moving.undo ? m.app_restore_undoing() : m.app_restoring(),
				tone: 'progress'
			}}
		/>
		<span class="text-gray-11 tabular-nums">{restoreText(moving)}</span>
		{#if may && moving.deployment_id && moving.state !== 'filled'}
			{@const id = moving.deployment_id}
			<Button
				size="sm"
				variant="outline"
				class="ml-auto"
				disabled={canceling}
				onclick={() => cancel(id)}
			>
				{m.action_cancel()}
			</Button>
		{/if}
	</div>
{:else if failed}
	<div class={ROW} data-testid="app-restore">
		<span class="font-medium text-danger-text">{m.app_restore_failed()}</span>
		<span class="text-gray-11" data-tooltip={failed.problem_detail ?? undefined}>
			{problemText(failed)}
		</span>
	</div>
{/if}
{#if undoable}
	<div class={ROW} data-testid="app-restored">
		<span class="font-medium">{m.app_restored()}</span>
		{#if last?.state === 'done' && last.finished_at}
			<RelativeTime iso={last.finished_at} class="text-gray-11" />
		{/if}
		{#if may}
			<Button size="sm" variant="outline" class="ml-auto" onclick={() => (going = true)}>
				{m.app_restore_undo()}
			</Button>
		{/if}
	</div>
{/if}

<ConfirmDialog
	bind:open={going}
	title={m.app_restore_undo_title()}
	description={m.app_restore_undo_text({ name })}
	confirmLabel={m.app_restore_undo()}
	onConfirm={undo}
/>
