<script lang="ts">
	import PageHeader from '#lib/components/common/PageHeader.svelte';
	import QueryError from '#lib/components/common/QueryError.svelte';
	import RowsSkeleton from '#lib/components/common/RowsSkeleton.svelte';
	import AttemptsCard from '#lib/features/instance/AttemptsCard.svelte';
	import BackupCard from '#lib/features/instance/BackupCard.svelte';
	import { backupsQuery } from '#lib/features/instance/backups.js';
	import RecoveryKeyCard from '#lib/features/instance/RecoveryKeyCard.svelte';
	import StorageCard from '#lib/features/instance/StorageCard.svelte';
	import { m } from '#lib/paraglide/messages.js';
	import { createQuery } from '@tanstack/svelte-query';

	/**
	 * The installation's own settings: its backup and the attempts in the wide column, the
	 * recovery key and the bucket beside them.
	 */
	const backups = createQuery(() => backupsQuery());
	let storageOpen = $state(false);
</script>

<PageHeader title={m.nav_installation()} />

<!-- The state first, then the key and the bucket; on a wide screen these stand beside the
     attempts, on a phone before them. -->
<div class="grid items-start gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(19rem,1fr)]">
	<div class="min-w-0 lg:col-start-1 lg:row-start-1">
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
	<div class="grid min-w-0 gap-6 lg:col-start-2 lg:row-span-2 lg:row-start-1">
		{#if backups.data}
			<RecoveryKeyCard backups={backups.data} />
		{/if}
		<StorageCard bind:open={storageOpen} />
	</div>
	{#if backups.data && backups.data.data.length > 0}
		<div class="min-w-0 lg:col-start-1 lg:row-start-2">
			<AttemptsCard backups={backups.data} />
		</div>
	{/if}
</div>
