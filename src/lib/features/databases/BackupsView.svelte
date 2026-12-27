<script lang="ts">
	import Card from '#lib/components/common/Card.svelte';
	import { IN_CARD } from '#lib/components/data/table-in-card.js';
	import { toastFailure } from '#lib/components/common/failure-toast.js';
	import { dbKeys } from './keys';
	import { queryClient } from '#lib/api/query-client.js';
	import type { Backup } from '#lib/api/types.js';
	import QueryError from '#lib/components/common/QueryError.svelte';
	import RelativeTime from '#lib/components/common/RelativeTime.svelte';
	import RowsSkeleton from '#lib/components/common/RowsSkeleton.svelte';
	import * as Table from '#lib/components/ui/table/index.js';
	import { bytes } from '#lib/features/fleet/units.js';
	import { dateTime } from '#lib/i18n/format.js';
	import { m } from '#lib/paraglide/messages.js';
	import { createQuery } from '@tanstack/svelte-query';
	import { toast } from 'svelte-sonner';
	import { backupNow, backupsQuery } from './api';
	import { useDatabase } from './context.svelte';
	import GatedButton from './GatedButton.svelte';
	import RestoreDialog from './RestoreDialog.svelte';
	import { knownBackupSize, windowPosition } from './restore';
	import StorageOff from '#lib/features/instance/StorageOff.svelte';
	import { backupModeLabel, backupsOff } from './status';

	const database = useDatabase();
	const db = $derived(database.db);
	// A server without storage has no backups: nothing to list, take or restore (all 501).
	const off = $derived(backupsOff(db.backup));
	const backups = createQuery(() => ({ ...backupsQuery(db.id), enabled: !off }));
	const list = $derived(
		[...(backups.data?.data ?? [])].sort(
			(a, b) => Date.parse(b.finished_at) - Date.parse(a.finished_at)
		)
	);
	const window = $derived({
		earliest: backups.data?.earliest_restore_at ?? null,
		latest: backups.data?.latest_restore_at ?? null
	});

	const backupGate = $derived(database.gate('backup'));
	const restoreGate = $derived(database.gate('restore'));

	let restoreOpen = $state(false);
	let preselect = $state<Backup | null>(null);
	function openRestore(backup: Backup | null) {
		preselect = backup;
		restoreOpen = true;
	}

	let starting = $state(false);
	async function startBackup() {
		starting = true;
		try {
			const result = await backupNow(db.id);
			toast.success(result.kind === 'pending' ? m.db_change_pending() : m.db_backup_started());
			void queryClient.invalidateQueries({ queryKey: dbKeys.backups(db.id) });
		} catch (error) {
			toastFailure(error);
		} finally {
			starting = false;
		}
	}
</script>

{#if off}
	<StorageOff what="backups" />
{:else}
	<div class="grid gap-6">
		<Card title={m.db_restore_window()}>
			{#snippet actions()}
				<div class="flex gap-2">
					<GatedButton gate={backupGate} disabled={starting} onclick={startBackup}>
						{starting ? m.state_working() : m.db_backup_now()}
					</GatedButton>
					<GatedButton
						gate={restoreGate.allowed && !backups.data?.data.length && !window.earliest
							? { allowed: false, reason: m.db_restore_window_none() }
							: restoreGate}
						variant="destructive"
						onclick={() => openRestore(null)}
					>
						{m.db_restore()}
					</GatedButton>
				</div>
			{/snippet}
			<div class="grid gap-3">
				<p class="flex flex-wrap gap-x-4 text-[13px] text-gray-11">
					<span>{backupModeLabel(db.backup.mode)}</span>
					<span>{m.db_window_retention({ days: db.backup.retention_days })}</span>
					{#if knownBackupSize(db.backup.storage_bytes) !== null}
						<span>{m.db_backup_storage({ size: bytes(db.backup.storage_bytes ?? 0) })}</span>
					{/if}
				</p>

				{#if db.restored_from}
					<p class="text-sm text-gray-11" data-testid="restored-from">
						{'time' in db.restored_from.target
							? m.db_restored_from_time({
									ref: db.restored_from.ref,
									time: dateTime(db.restored_from.target.time)
								})
							: m.db_restored_from_backup({
									ref: db.restored_from.ref,
									backup: db.restored_from.target.backup
								})}
					</p>
				{/if}

				{#if db.backup.retention_failed_at}
					<div class="notice grid gap-1 text-sm" role="status">
						<p>
							<span>
								{m.db_backup_retention_failing({ time: dateTime(db.backup.retention_failed_at) })}
							</span>
						</p>
						{#if db.backup.retention_error}
							<code class="pl-6 font-mono text-[12px] break-words">
								{db.backup.retention_error}
							</code>
						{/if}
					</div>
				{/if}
				{#if !db.backup.healthy && !db.backup.retention_failed_at}
					<p class="notice" role="status">
						{m.db_message_archive_failing()}
					</p>
				{/if}

				{#if backups.isPending}
					<RowsSkeleton rows={1} columns={2} />
				{:else if window.earliest && window.latest}
					<div class="grid gap-2" data-testid="restore-window">
						<div class="relative h-2 rounded-full bg-accent-subtle" aria-hidden="true">
							<div class="absolute inset-0 rounded-full bg-accent-text/25"></div>
							{#each list as backup (backup.name)}
								<span
									class="absolute top-1/2 size-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-surface bg-accent-text"
									style:left="{windowPosition(backup.finished_at, window)}%"
								></span>
							{/each}
						</div>
						<div class="flex flex-wrap justify-between gap-2 text-xs text-gray-11 tabular-nums">
							<span><time datetime={window.earliest}>{dateTime(window.earliest)}</time></span>
							<span><time datetime={window.latest}>{dateTime(window.latest)}</time></span>
						</div>
						<p class="sr-only">
							{m.db_window_range({ from: dateTime(window.earliest), to: dateTime(window.latest) })}
						</p>
					</div>
				{:else}
					<p class="text-sm text-gray-11">
						{m.db_restore_window_none()}
					</p>
				{/if}
			</div>
		</Card>

		<Card title={m.db_tab_backups()} count={list.length ? String(list.length) : undefined} flush>
			{#if backups.isPending}
				<div class="px-5"><RowsSkeleton rows={4} columns={4} /></div>
			{:else if backups.isError}
				<div class="p-5">
					<QueryError error={backups.error} retry={() => backups.refetch()} />
				</div>
			{:else if list.length === 0}
				<p class="px-5 py-4 text-sm text-gray-11">
					{m.db_backups_empty()}
				</p>
			{:else}
				<div>
					<Table.Root class={IN_CARD}>
						<Table.Header>
							<Table.Row class="hover:bg-transparent">
								<Table.Head>{m.field_finished()}</Table.Head>
								<Table.Head class="hidden md:table-cell">{m.field_name()}</Table.Head>
								<Table.Head class="hidden text-right sm:table-cell">{m.field_size()}</Table.Head>
								<Table.Head class="w-24">
									<span class="sr-only">{m.field_actions()}</span>
								</Table.Head>
							</Table.Row>
						</Table.Header>
						<Table.Body>
							{#each list as backup (backup.name)}
								<Table.Row>
									<Table.Cell>
										<span class="tabular-nums">{dateTime(backup.finished_at)}</span>
										<!-- On a phone the size is under the time, so that "restore" stays in sight. -->
										<span class="ml-1 text-xs text-gray-11 max-sm:ml-0 max-sm:block">
											<RelativeTime iso={backup.finished_at} />
											<span class="tabular-nums sm:hidden">· {bytes(backup.size_bytes)}</span>
										</span>
									</Table.Cell>
									<Table.Cell class="hidden font-mono text-[12.5px] text-gray-11 md:table-cell">
										{backup.name}
									</Table.Cell>
									<Table.Cell class="hidden text-right tabular-nums sm:table-cell">
										{bytes(backup.size_bytes)}
									</Table.Cell>
									<Table.Cell class="text-right">
										<GatedButton
											gate={restoreGate}
											variant="ghost"
											label={m.db_restore_named({ name: dateTime(backup.finished_at) })}
											onclick={() => openRestore(backup)}
										>
											{m.db_restore()}
										</GatedButton>
									</Table.Cell>
								</Table.Row>
							{/each}
						</Table.Body>
					</Table.Root>
				</div>
			{/if}
		</Card>
	</div>
{/if}

{#if backups.data && !off}
	<RestoreDialog bind:open={restoreOpen} backups={backups.data} {preselect} />
{/if}
