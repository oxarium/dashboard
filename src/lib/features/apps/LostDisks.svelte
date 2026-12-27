<script lang="ts">
	import ConfirmDialog from '#lib/components/common/ConfirmDialog.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { m } from '#lib/paraglide/messages.js';
	import type { ResolvedPathname } from '$app/types';

	/**
	 * The server of the app is lost and its disks with it, and nothing brings them back by itself.
	 * It stands still until somebody restores them or says that it may begin anew: started by
	 * itself it would stand there empty, with its set-up page open to whoever comes first.
	 */
	let {
		name,
		text,
		backups,
		may,
		onempty
	}: {
		name: string;
		/** What it means to start it empty, where it is not an app with a set-up page. */
		text?: string | undefined;
		/** Where its backups are listed, for whoever may bring back one that is there. */
		backups?: ResolvedPathname | undefined;
		/** Whoever sees this may start it empty. */
		may: boolean;
		/** Starts it with new, empty disks. */
		onempty: () => Promise<unknown>;
	} = $props();

	let asking = $state(false);
</script>

<div
	class="flex min-h-12 flex-wrap items-center gap-x-3 gap-y-2 border-b border-line px-5 py-2.5 text-sm"
	data-testid="app-disks-lost"
>
	<p class="min-w-0 flex-1 basis-48 font-medium text-danger-text">{m.app_lost_disks()}</p>
	<div class="flex flex-wrap gap-2">
		{#if backups}
			<Button size="sm" variant="outline" href={backups}>{m.db_restore()}</Button>
		{/if}
		{#if may}
			<Button size="sm" variant={backups ? 'ghost' : 'outline'} onclick={() => (asking = true)}>
				{m.app_lost_empty()}
			</Button>
		{/if}
	</div>
</div>

<ConfirmDialog
	bind:open={asking}
	title={m.app_lost_empty_title({ name })}
	description={text ?? m.app_lost_empty_text()}
	confirmLabel={m.app_lost_empty()}
	onConfirm={onempty}
/>
