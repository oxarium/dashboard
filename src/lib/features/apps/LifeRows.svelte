<script lang="ts">
	import ConfirmDialog from '#lib/components/common/ConfirmDialog.svelte';
	import { toastFailure } from '#lib/components/common/failure-toast.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { imagesText } from '#lib/features/compute/status.js';
	import StatusBadge from '#lib/features/fleet/StatusBadge.svelte';
	import { m } from '#lib/paraglide/messages.js';
	import type { ResolvedPathname } from '$app/types';
	import { toast } from 'svelte-sonner';
	import LostDisks from './LostDisks.svelte';
	import RestoreRow from './RestoreRow.svelte';
	import { problemText, wayText, type DiskHolder } from './backups';
	import type { Life } from './life.svelte.js';

	/**
	 * What an app does besides serving, as the first lines of its card: the newer version on its
	 * way, the restore, the disks that are gone, the update that found no backup. Nothing while
	 * there is nothing to say.
	 */
	let {
		life,
		holder,
		name,
		backups,
		mayStart,
		mayRestore,
		file,
		onchange
	}: {
		life: Life;
		holder: DiskHolder;
		name: string;
		/** Where its backups are listed. */
		backups: ResolvedPathname;
		/** Whoever sees this may start another version of it. */
		mayStart: boolean;
		mayRestore: boolean;
		/** Where somebody's own compose file is changed, and with it the app updated. */
		file?: ResolvedPathname | undefined;
		onchange: () => unknown;
	} = $props();

	let canceling = $state(false);
	async function cancel() {
		canceling = true;
		try {
			await life.cancel();
			toast.success(m.apps_update_canceled());
		} catch (error) {
			toastFailure(error);
		} finally {
			canceling = false;
		}
	}
	let unprotected = $state(false);

	const ROW =
		'flex min-h-12 flex-wrap items-center gap-x-3 gap-y-1 border-b border-line px-5 py-2.5 text-sm';
</script>

{#if life.newer}
	<div class={ROW} data-testid="app-updating" aria-live="polite">
		<StatusBadge view={{ label: m.apps_updating(), tone: 'progress' }} />
		{#if life.awaited}
			<span class="text-gray-11 tabular-nums">{imagesText(life.awaited)}</span>
		{:else if life.saving}
			<span class="text-gray-11 tabular-nums">
				{m.app_backup_first()} · {wayText(life.saving)}
			</span>
		{/if}
		{#if mayStart && life.cancelable}
			<Button size="sm" variant="outline" class="ml-auto" disabled={canceling} onclick={cancel}>
				{m.apps_update_cancel()}
			</Button>
		{/if}
	</div>
{/if}
{#if life.lost}
	<LostDisks
		{name}
		backups={life.good && mayRestore ? backups : undefined}
		may={mayStart}
		onempty={() => life.update({ empty_disks: true })}
	/>
{/if}
{#if life.backups}
	<RestoreRow {holder} {name} backups={life.backups} lost={life.lost} may={mayRestore} {onchange} />
{/if}
{#if life.unsaved}
	<div class={ROW} data-testid="app-update-unsaved">
		<p class="min-w-0 flex-1 basis-56">
			<span class="font-medium text-danger-text">{m.app_update_no_backup()}</span>
			{#if life.lastTry?.state === 'failed'}
				<span class="text-gray-11" data-tooltip={life.lastTry.problem_detail ?? undefined}>
					{problemText(life.lastTry)}
				</span>
			{/if}
		</p>
		{#if mayStart && file}
			<Button size="sm" variant="outline" href={file}>{m.app_update_without()}</Button>
		{:else if mayStart}
			<Button size="sm" variant="outline" onclick={() => (unprotected = true)}>
				{m.app_update_without()}
			</Button>
		{/if}
	</div>
{/if}

<ConfirmDialog
	bind:open={unprotected}
	title={m.app_update_without_title({ name })}
	description={m.app_update_without_text()}
	confirmLabel={m.app_update_without()}
	onConfirm={() => life.update({ without_backup: true })}
/>
