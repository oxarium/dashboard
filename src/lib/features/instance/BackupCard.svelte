<script lang="ts">
	import Card from '#lib/components/common/Card.svelte';
	import RelativeTime from '#lib/components/common/RelativeTime.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Table from '#lib/components/ui/table/index.js';
	import { bytes } from '#lib/features/fleet/units.js';
	import { dateTime, duration } from '#lib/i18n/format.js';
	import { m } from '#lib/paraglide/messages.js';
	import { cn } from '#lib/utils.js';
	import {
		attemptOf,
		type BackupAttempt,
		type BackupState,
		type InstanceBackup,
		type InstanceBackups
	} from './backups';

	/**
	 * The installation's backup: its state first (the last good one, or what is wrong), then the
	 * newest attempts. A failed attempt says why under its result.
	 */
	let {
		backups,
		onstorage
	}: {
		backups: InstanceBackups;
		/** `off`: no bucket. Leads to the storage settings. */
		onstorage?: () => void;
	} = $props();

	const STATE: Record<BackupState, { word: () => string; dot: string; text?: string }> = {
		ok: { word: m.backup_state_ok, dot: 'text-moss' },
		late: { word: m.backup_state_late, dot: 'text-amber', text: 'text-warning-text' },
		none: { word: m.backup_state_none, dot: 'text-gray-8' },
		off: { word: m.backup_state_off, dot: 'text-gray-8' },
		superseded: { word: m.backup_state_superseded, dot: 'text-red', text: 'text-danger-text' }
	};
	const RESULT: Record<BackupAttempt, { word: () => string; dot: string }> = {
		ok: { word: m.backup_result_ok, dot: 'text-moss' },
		failed: { word: m.backup_result_failed, dot: 'text-red' },
		running: { word: m.backup_result_running, dot: 'text-amber' },
		lost: { word: m.backup_result_lost, dot: 'text-gray-8' }
	};
	const state = $derived(STATE[backups.state]);
	const took = (b: InstanceBackup) =>
		b.finished_at ? duration(Date.parse(b.finished_at) - Date.parse(b.started_at)) : '–';
</script>

<Card title={m.backup_title()} flush class="min-w-0">
	<ul class="rows" data-testid="backup-state">
		<li class="row flex-wrap gap-x-3 gap-y-1 py-2.5">
			<span class={cn('flex items-center gap-2 font-medium', state.text)}>
				<span class={cn('dot', state.dot)} aria-hidden="true"></span>{state.word()}
			</span>
			{#if backups.state === 'superseded'}
				<span class="min-w-0 basis-full text-[13px] text-gray-11 sm:flex-1 sm:basis-auto">
					{m.backup_superseded_line()}
				</span>
			{:else if backups.state === 'off'}
				<span class="min-w-0 flex-1 text-[13px] text-gray-11">{m.backup_off_line()}</span>
				{#if onstorage}
					<Button size="sm" variant="outline" onclick={onstorage}>{m.backup_set_storage()}</Button>
				{/if}
			{:else if backups.last_good}
				<span class="min-w-0 flex-1 text-[13px] text-gray-11">
					{m.backup_last_good()}
					<RelativeTime iso={backups.last_good.started_at} />
					{#if backups.last_good.bytes !== null}· {bytes(backups.last_good.bytes)}{/if}
				</span>
			{/if}
		</li>
		{#if backups.recovered}
			<li class="row py-2.5 text-[13px] text-gray-11">
				{m.backup_recovered({ time: dateTime(backups.recovered.backup_at) })}
			</li>
		{/if}
	</ul>
	{#if backups.data.length > 0}
		<div class="border-t border-line">
			<Table.Root perPage={10}>
				<Table.Header>
					<Table.Row class="hover:bg-transparent">
						<Table.Head>{m.field_started()}</Table.Head>
						<Table.Head>{m.field_status()}</Table.Head>
						<Table.Head class="hidden text-right sm:table-cell">{m.field_size()}</Table.Head>
						<Table.Head class="hidden text-right md:table-cell">{m.field_duration()}</Table.Head>
					</Table.Row>
				</Table.Header>
				<Table.Body>
					{#each backups.data as backup, i (backup.id)}
						{@const result = RESULT[attemptOf(backup, i === 0)]}
						<Table.Row data-testid="backup-attempt">
							<Table.Cell class="align-top whitespace-nowrap">
								<RelativeTime iso={backup.started_at} />
							</Table.Cell>
							<Table.Cell class="align-top">
								<span class="inline-flex items-center gap-2 whitespace-nowrap">
									<span class={cn('dot', result.dot)} aria-hidden="true"></span>{result.word()}
								</span>
								{#if backup.error}
									<span class="block text-[13px] text-danger-text">{backup.error}</span>
								{/if}
							</Table.Cell>
							<Table.Cell
								class="hidden text-right align-top text-gray-11 tabular-nums sm:table-cell"
							>
								{backup.bytes !== null ? bytes(backup.bytes) : '–'}
							</Table.Cell>
							<Table.Cell
								class="hidden text-right align-top text-gray-11 tabular-nums md:table-cell"
							>
								{took(backup)}
							</Table.Cell>
						</Table.Row>
					{/each}
				</Table.Body>
			</Table.Root>
		</div>
	{/if}
</Card>
