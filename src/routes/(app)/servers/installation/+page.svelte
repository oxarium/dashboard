<script lang="ts">
	import PageHeader from '#lib/components/common/PageHeader.svelte';
	import QueryError from '#lib/components/common/QueryError.svelte';
	import RowsSkeleton from '#lib/components/common/RowsSkeleton.svelte';
	import AttemptsCard from '#lib/features/instance/AttemptsCard.svelte';
	import BackupCard from '#lib/features/instance/BackupCard.svelte';
	import { backupsQuery } from '#lib/features/instance/backups.js';
	import RecoveryKeyCard from '#lib/features/instance/RecoveryKeyCard.svelte';
	import { storageQuery } from '#lib/features/instance/settings.js';
	import StorageCard from '#lib/features/instance/StorageCard.svelte';
	import { useShell } from '#lib/features/shell/context.svelte.js';
	import { m } from '#lib/paraglide/messages.js';
	import { createQuery } from '@tanstack/svelte-query';

	/**
	 * The installation's own settings: its backup, the recovery key and the bucket. A server
	 * without the backups (`instance_backups`) still keeps its bucket here. The key comes with the
	 * bucket: one that keeps the backups itself has it on the same disk.
	 */
	const shell = useShell();
	const backed = $derived(shell.has('instance_backups'));
	const backups = createQuery(() => ({
		...backupsQuery(),
		enabled: backed
	}));
	const storage = createQuery(() => storageQuery());
	let storageOpen = $state(false);
	// With attempts the state runs across the page and the key and the bucket stand beside the
	// attempts; without, beside the state.
	const attempts = $derived((backups.data?.data.length ?? 0) > 0);
</script>

<PageHeader title={m.nav_installation()} />

{#if !backed}
	<StorageCard bind:open={storageOpen} alone />
{:else}
	<!-- The state first, then the key and the bucket, then the attempts (on a wide screen the key
	     and the bucket stand beside them). -->
	<div class="grid items-start gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(19rem,1fr)]">
		<div class={['min-w-0', attempts && 'lg:col-span-2']}>
			{#if backups.isPending}
				<div class="rounded-lg border border-line bg-sheet p-5">
					<RowsSkeleton rows={6} columns={4} />
				</div>
			{:else if backups.isError}
				<QueryError error={backups.error} retry={() => backups.refetch()} />
			{:else}
				<BackupCard backups={backups.data} onstorage={() => (storageOpen = true)} />
			{/if}
		</div>
		<div class={['grid min-w-0 gap-6 lg:col-start-2', attempts && 'lg:row-start-2']}>
			{#if backups.data && !storage.isPending && storage.data?.source !== 'server'}
				<RecoveryKeyCard backups={backups.data} />
			{/if}
			<StorageCard bind:open={storageOpen} />
		</div>
		{#if backups.data && attempts}
			<div class="min-w-0 lg:col-start-1 lg:row-start-2">
				<AttemptsCard backups={backups.data} />
			</div>
		{/if}
	</div>
{/if}
