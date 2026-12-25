<script lang="ts">
	import Card from '#lib/components/common/Card.svelte';
	import RelativeTime from '#lib/components/common/RelativeTime.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { bytes } from '#lib/features/fleet/units.js';
	import { dateTime } from '#lib/i18n/format.js';
	import { m } from '#lib/paraglide/messages.js';
	import { cn } from '#lib/utils.js';
	import type { BackupState, InstanceBackups } from './backups';

	/**
	 * The installation's backup in a word: the last good one, or what is wrong. `off` leads to the
	 * storage form. A server that keeps its backups itself says for how long and offers a bucket:
	 * somebody chose that at the install, so no colour of trouble.
	 */
	let {
		backups,
		days,
		onstorage
	}: {
		backups: InstanceBackups;
		/** The backups are on the server's own disk, for this many days. */
		days?: number;
		/** Leads to the storage form. */
		onstorage?: () => void;
	} = $props();

	const STATE: Record<BackupState, { word: () => string; dot: string; text?: string }> = {
		ok: { word: m.backup_state_ok, dot: 'text-moss' },
		late: { word: m.backup_state_late, dot: 'text-amber', text: 'text-warning-text' },
		none: { word: m.backup_state_none, dot: 'text-gray-8' },
		off: { word: m.backup_state_off, dot: 'text-gray-8' },
		superseded: { word: m.backup_state_superseded, dot: 'text-red', text: 'text-danger-text' }
	};
	const state = $derived(STATE[backups.state]);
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
				{#if onstorage}
					<Button size="sm" variant="outline" class="ml-auto" onclick={onstorage}>
						{m.backup_set_storage()}
					</Button>
				{/if}
			{:else if backups.last_good}
				<span class="min-w-0 flex-1 text-[13px] text-gray-11">
					{m.backup_last_good()}
					<RelativeTime iso={backups.last_good.started_at} />
					{#if backups.last_good.bytes !== null}· {bytes(backups.last_good.bytes)}{/if}
				</span>
			{/if}
		</li>
		{#if days !== undefined}
			<li class="row flex-wrap gap-x-3 gap-y-2 py-2.5">
				<span class="min-w-0 flex-1 basis-60 text-[13px]" data-testid="storage-on-server">
					{m.storage_on_server({ days })}
				</span>
				<Button size="sm" variant="outline" onclick={onstorage}>{m.storage_set_bucket()}</Button>
			</li>
		{/if}
		{#if backups.recovered}
			<li class="row py-2.5 text-[13px] text-gray-11">
				{m.backup_recovered({ time: dateTime(backups.recovered.backup_at) })}
			</li>
		{/if}
	</ul>
</Card>
