<script lang="ts">
	import { queryClient } from '#lib/api/query-client.js';
	import Card from '#lib/components/common/Card.svelte';
	import EmptyState from '#lib/components/common/EmptyState.svelte';
	import ItemHeader from '#lib/components/common/ItemHeader.svelte';
	import PageHeader from '#lib/components/common/PageHeader.svelte';
	import QueryError from '#lib/components/common/QueryError.svelte';
	import RelativeTime from '#lib/components/common/RelativeTime.svelte';
	import RowsSkeleton from '#lib/components/common/RowsSkeleton.svelte';
	import Switch from '#lib/components/common/Switch.svelte';
	import { toastFailure } from '#lib/components/common/failure-toast.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Table from '#lib/components/ui/table/index.js';
	import type { ServiceRuntime } from '#lib/features/compute/api.js';
	import GatedButton from '#lib/features/databases/GatedButton.svelte';
	import { roleGate, type Gate } from '#lib/features/databases/permissions.js';
	import StatusBadge from '#lib/features/fleet/StatusBadge.svelte';
	import { bytes } from '#lib/features/fleet/units.js';
	import StorageOff from '#lib/features/instance/StorageOff.svelte';
	import { useShell } from '#lib/features/shell/context.svelte.js';
	import { dateTime, formatNumber, shortDate } from '#lib/i18n/format.js';
	import { m } from '#lib/paraglide/messages.js';
	import { to } from '#lib/routes.js';
	import type { ResolvedPathname } from '$app/types';
	import { createQuery } from '@tanstack/svelte-query';
	import { toast } from 'svelte-sonner';
	import LostDisks from './LostDisks.svelte';
	import RestoreAppDialog from './RestoreAppDialog.svelte';
	import RestoreRow from './RestoreRow.svelte';
	import {
		backupsQuery,
		backupUnderWay,
		disksLost,
		lastGood,
		problemText,
		restoreUnderWay,
		stoodStill,
		underWay,
		wayText,
		WHY,
		type AppBackup,
		type BackupSettings,
		type DiskHolder
	} from './backups';

	/**
	 * The backups of an app, or of something added to a project: the list with the way back to each,
	 * beside it when the next one comes and what is in them.
	 */
	let {
		holder,
		name,
		production,
		services,
		serving,
		back,
		mayStart,
		refresh
	}: {
		holder: DiskHolder;
		name: string;
		/** What runs there is changed by admins only. */
		production: boolean;
		services: readonly ServiceRuntime[] | undefined;
		/** The deployment that serves. */
		serving: string | null;
		/** The page that this one is a part of. */
		back?: { href: ResolvedPathname; label: string };
		/** Whoever sees this may start it anew, with empty disks if those it had are gone. */
		mayStart: boolean;
		/** Asks for everything about it once more. */
		refresh: () => unknown;
	} = $props();

	const shell = useShell();
	const query = createQuery(() => backupsQuery(holder));
	const backups = $derived(query.data);
	const restoring = $derived(backups ? restoreUnderWay(backups) : null);
	const lost = $derived(!restoring && disksLost(services));
	// A restore is over: the services, the disks and the version are asked for once more.
	let moved: boolean | undefined;
	$effect(() => {
		const now = restoring !== null;
		if (moved && !now) void refresh();
		moved = now;
	});

	const gate = $derived(roleGate(shell.role, 'backup', production));
	const admin = $derived(gate.allowed);
	const nowGate = $derived<Gate>(
		gate.allowed && backups && backupUnderWay(backups)
			? { allowed: false, reason: m.error_backup_running() }
			: gate
	);
	const restoreGate = $derived<Gate>(
		gate.allowed && restoring ? { allowed: false, reason: m.app_restoring() } : gate
	);

	let starting = $state(false);
	async function backUp() {
		starting = true;
		try {
			if (!(await holder.backUp())) toast.info(m.db_change_pending());
			await query.refetch();
		} catch (error) {
			toastFailure(error);
		} finally {
			starting = false;
		}
	}

	let changing = $state(false);
	async function change(settings: BackupSettings) {
		changing = true;
		try {
			const page = await holder.change(settings);
			if (page) queryClient.setQueryData(holder.key, page);
			else toast.info(m.db_change_pending());
		} catch (error) {
			toastFailure(error);
		} finally {
			changing = false;
		}
	}

	let chosen = $state<AppBackup | null>(null);
	let restoreOpen = $state(false);

	const newest = $derived(backups ? lastGood(backups) : undefined);
	/** Where the shared Postgres has backups of its own. */
	const database = $derived(shell.workspace ? to.appsDatabase(shell.workspace.slug) : undefined);

	type Remark = { text: string; tone: string; detail?: string | null };
	/** What a line of the list has to say besides its numbers. */
	const remarks = (one: AppBackup): Remark[] => {
		const still = stoodStill(one);
		return [
			...(one.state === 'failed'
				? [{ text: problemText(one), tone: 'text-danger-text', detail: one.problem_detail }]
				: []),
			...(one.whole === false
				? [{ text: m.app_backup_not_whole(), tone: 'text-warning-text' }]
				: []),
			...(still ? [{ text: still, tone: 'text-gray-11' }] : []),
			...(one.delete_after
				? [
						{
							text: m.app_backup_goes({ date: shortDate(one.delete_after) }),
							tone: 'text-gray-11'
						}
					]
				: [])
		];
	};
	const size = (value: number | null) => (value === null ? '–' : bytes(value));

	const NOTE = 'block text-[13px] font-normal text-gray-11';
	const TERM = 'min-w-0 flex-1 text-gray-11';
</script>

{#snippet now()}
	{#if backups && backups.reason === null}
		<GatedButton
			gate={nowGate}
			variant="default"
			size="default"
			disabled={starting}
			onclick={backUp}
		>
			{starting ? m.state_working() : m.db_backup_now()}
		</GatedButton>
	{/if}
{/snippet}
{#if back}
	<ItemHeader title={m.nav_backups()} {back} actions={now} />
{:else}
	<PageHeader title={m.nav_backups()} actions={now} />
{/if}

{#if query.isPending}
	<Card title={m.nav_backups()} flush>
		<div class="px-5"><RowsSkeleton rows={4} columns={4} /></div>
	</Card>
{:else if query.isError}
	<QueryError error={query.error} retry={() => query.refetch()} />
{:else if !backups}
	<!-- A server that is older than the console. -->
	<EmptyState icon="rotate-ccw-clock" title={m.apps_disks_not_backed_up()} />
{:else if backups.reason === 'no_storage' && backups.data.length === 0}
	<StorageOff what="backups" />
{:else if backups.reason === 'no_disks' && backups.data.length === 0}
	<EmptyState icon="rotate-ccw-clock" title={m.app_backup_no_disks()} />
{:else}
	<div class="grid items-start gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(19rem,1fr)]">
		<Card
			title={m.nav_backups()}
			count={backups.data.length > 0 ? formatNumber(backups.data.length) : undefined}
			flush
			class="min-w-0"
		>
			{#if lost}
				<LostDisks
					{name}
					text={holder.emptyText?.()}
					may={mayStart}
					onempty={async () => {
						await holder.update({ empty_disks: true });
						await refresh();
					}}
				/>
			{/if}
			<RestoreRow {holder} {name} {backups} {lost} may={admin} onchange={refresh} />
			{#if backups.reason === 'agent_too_old'}
				<div
					class="flex min-h-12 flex-wrap items-center gap-x-3 gap-y-1 border-b border-line px-5 py-2.5 text-sm"
				>
					<span class="min-w-0 flex-1 basis-48">{m.app_backup_agent_old()}</span>
					{#if shell.operator}
						<Button size="sm" variant="outline" href={to.nodes()}>{m.nav_nodes()}</Button>
					{/if}
				</div>
			{/if}
			{#if backups.data.length === 0}
				<p class="px-5 py-4 text-sm text-gray-11">{m.db_backups_empty()}</p>
			{:else}
				<Table.Root>
					<Table.Header>
						<Table.Row class="hover:bg-transparent">
							<Table.Head class="max-sm:w-full">{m.db_restore_time()}</Table.Head>
							<Table.Head class="hidden sm:table-cell">{m.app_backup_why()}</Table.Head>
							<Table.Head class="text-right">{m.field_size()}</Table.Head>
							<Table.Head class="hidden text-right md:table-cell">
								{m.app_backup_added()}
							</Table.Head>
							<Table.Head class="sm:w-24">
								<span class="sr-only">{m.field_actions()}</span>
							</Table.Head>
						</Table.Row>
					</Table.Header>
					<Table.Body>
						{#each backups.data as one (one.id)}
							{@const time = dateTime(one.moment ?? one.finished_at ?? one.created_at)}
							<Table.Row data-testid="app-backup">
								<Table.Cell class="whitespace-normal">
									{#if underWay(one)}
										<StatusBadge view={{ label: wayText(one), tone: 'progress' }} />
									{:else}
										<span class="tabular-nums">{time}</span>
									{/if}
									<span class="block text-[13px] text-gray-11 sm:hidden">{WHY[one.why]()}</span>
									{#each remarks(one) as remark (remark.text)}
										<span
											class={['block text-[13px]', remark.tone]}
											data-tooltip={remark.detail ?? undefined}
										>
											{remark.text}
										</span>
									{/each}
								</Table.Cell>
								<Table.Cell class="hidden text-gray-11 sm:table-cell">{WHY[one.why]()}</Table.Cell>
								<Table.Cell class="text-right tabular-nums">{size(one.bytes)}</Table.Cell>
								<Table.Cell class="hidden text-right text-gray-11 tabular-nums md:table-cell">
									{size(one.new_bytes)}
								</Table.Cell>
								<Table.Cell class="text-right">
									{#if one.state === 'done'}
										<GatedButton
											gate={restoreGate}
											variant="ghost"
											label={m.db_restore_named({ name: time })}
											onclick={() => {
												chosen = one;
												restoreOpen = true;
											}}
										>
											{m.db_restore()}
										</GatedButton>
									{/if}
								</Table.Cell>
							</Table.Row>
						{/each}
					</Table.Body>
				</Table.Root>
			{/if}
		</Card>

		<div class="grid min-w-0 gap-6">
			<Card title={m.app_backup_nightly()} flush>
				<dl class="rows text-sm" data-testid="app-backup-facts">
					{#if backups.next_at}
						<div class="row min-h-11">
							<dt class={TERM}>{m.app_backup_next()}</dt>
							<dd><RelativeTime iso={backups.next_at} /></dd>
						</div>
					{/if}
					{#if backups.bytes_stored !== null}
						<div class="row min-h-11">
							<dt class={TERM}>{m.app_backup_stored()}</dt>
							<dd class="tabular-nums">{bytes(backups.bytes_stored)}</dd>
						</div>
					{/if}
					<div class="row min-h-11 gap-x-4 py-2">
						<dt class="text-gray-11">{m.app_backup_kept()}</dt>
						<dd class="min-w-0 flex-1 text-right">
							{backups.on_this_server ? m.app_backup_kept_server() : m.app_backup_kept_bucket()}
						</dd>
					</div>
				</dl>
				{#if backups.on_this_server}
					<div
						class="flex flex-wrap items-center gap-x-3 gap-y-2 border-t border-line px-5 py-3 text-[13px]"
					>
						<p class="min-w-0 flex-1 basis-48">{m.app_backup_on_server()}</p>
						{#if shell.operator}
							<Button size="sm" variant="outline" href={to.serversInstallation()}>
								{m.storage_set_bucket()}
							</Button>
						{/if}
					</div>
				{/if}
				{#if backups.key_saved === false}
					<p class="border-t border-line px-5 py-3 text-[13px] text-warning-text">
						{m.app_backup_key_unsaved()}
					</p>
				{/if}
			</Card>

			<Card title={m.nav_settings()} flush>
				<ul class="rows text-sm" data-testid="app-backup-settings">
					{#each backups.disks as disk (disk.id)}
						<li class="row min-h-12 gap-x-3 py-2">
							<span class="min-w-0 flex-1">
								<span id="disk-{disk.id}" class="block truncate font-medium">
									{m.app_backup_disk({ name: disk.name })}
								</span>
								{#if !disk.backed_up}<span class={NOTE}>{m.app_backup_disk_off()}</span>{/if}
							</span>
							<Switch
								checked={disk.backed_up}
								disabled={!admin || changing}
								reason={gate.reason}
								labelledby="disk-{disk.id}"
								onchange={(next) => change({ disks: [{ id: disk.id, backed_up: next }] })}
							/>
						</li>
					{/each}
					{#each backups.databases as one (one.service)}
						<li class="row min-h-12 gap-x-3 py-2">
							<span class="min-w-0 flex-1">
								<span class="block truncate font-medium">
									{m.app_backup_database({ name: one.service })}
								</span>
								{#if !one.backed_up}
									<span class={NOTE}>
										{one.reason === 'elsewhere'
											? m.app_backup_database_elsewhere()
											: m.app_backup_disk_off()}
									</span>
								{/if}
							</span>
							{#if one.backed_up}
								<span class="text-gray-11">{m.app_backup_included()}</span>
							{:else if database}
								<Button size="sm" variant="outline" href={database}>
									{m.app_restore_database_go()}
								</Button>
							{/if}
						</li>
					{/each}
					<li class="row min-h-12 gap-x-3 py-2">
						<span class="min-w-0 flex-1">
							<span id="stop-app" class="block font-medium">{m.app_backup_stop()}</span>
							{#if newest?.whole === false && !backups.stop_app}
								<span class="block text-[13px] text-warning-text">{m.app_backup_stop_why()}</span>
							{/if}
							<span class={NOTE}>{m.app_backup_stop_note()}</span>
						</span>
						<Switch
							checked={backups.stop_app}
							disabled={!admin || changing}
							reason={gate.reason}
							labelledby="stop-app"
							onchange={(next) => change({ stop_app: next })}
						/>
					</li>
					<li class="row min-h-12 gap-x-3 py-2">
						<span class="min-w-0 flex-1">
							<span id="check-backups" class="block font-medium">{m.app_backup_check()}</span>
							{#if backups.check.last_at}
								<span class={NOTE}>
									<RelativeTime iso={backups.check.last_at} />
									{#if backups.check.bytes !== null}· {bytes(backups.check.bytes)}{/if}
									·
									<span class={[backups.check.ok === false && 'font-medium text-danger-text']}>
										{backups.check.ok === false
											? m.app_backup_check_bad()
											: m.app_backup_check_ok()}
									</span>
								</span>
							{/if}
						</span>
						<Switch
							checked={backups.check.on}
							disabled={!admin || changing}
							reason={gate.reason}
							labelledby="check-backups"
							onchange={(next) => change({ check: next })}
						/>
					</li>
				</ul>
			</Card>
		</div>
	</div>
	{#if chosen}
		<RestoreAppDialog
			bind:open={restoreOpen}
			{holder}
			{name}
			backup={chosen}
			now={backups}
			{serving}
			{lost}
			{database}
			onstarted={refresh}
		/>
	{/if}
{/if}
