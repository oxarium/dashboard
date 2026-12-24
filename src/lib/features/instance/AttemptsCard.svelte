<script lang="ts">
	import Card from '#lib/components/common/Card.svelte';
	import RelativeTime from '#lib/components/common/RelativeTime.svelte';
	import * as Table from '#lib/components/ui/table/index.js';
	import { bytes } from '#lib/features/fleet/units.js';
	import { duration } from '#lib/i18n/format.js';
	import { m } from '#lib/paraglide/messages.js';
	import { cn } from '#lib/utils.js';
	import {
		attemptOf,
		type BackupAttempt,
		type InstanceBackup,
		type InstanceBackups
	} from './backups';

	/** The newest attempts of the installation's backup; a failed one says why. */
	let { backups }: { backups: InstanceBackups } = $props();

	const RESULT: Record<BackupAttempt, { word: () => string; dot: string }> = {
		ok: { word: m.backup_result_ok, dot: 'text-moss' },
		failed: { word: m.backup_result_failed, dot: 'text-red' },
		running: { word: m.backup_result_running, dot: 'text-amber' },
		lost: { word: m.backup_result_lost, dot: 'text-gray-8' }
	};
	const took = (b: InstanceBackup) =>
		b.finished_at ? duration(Date.parse(b.finished_at) - Date.parse(b.started_at)) : '–';
</script>

<Card title={m.backup_attempts()} flush class="min-w-0">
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
					<Table.Cell class="align-top whitespace-normal">
						<span
							class="inline-flex items-center gap-2 whitespace-nowrap"
							data-tooltip={backup.error ?? undefined}
						>
							<span class={cn('dot', result.dot)} aria-hidden="true"></span>{result.word()}
						</span>
						<!-- The same reason as the attempt before is not said again. -->
						{#if backup.error && backup.error !== backups.data[i - 1]?.error}
							<span class="block text-[13px] text-danger-text">{backup.error}</span>
						{/if}
					</Table.Cell>
					<Table.Cell class="hidden text-right align-top text-gray-11 tabular-nums sm:table-cell">
						{backup.bytes !== null ? bytes(backup.bytes) : '–'}
					</Table.Cell>
					<Table.Cell class="hidden text-right align-top text-gray-11 tabular-nums md:table-cell">
						{took(backup)}
					</Table.Cell>
				</Table.Row>
			{/each}
		</Table.Body>
	</Table.Root>
</Card>
