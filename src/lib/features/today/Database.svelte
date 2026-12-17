<script lang="ts">
	import Card from '#lib/components/common/Card.svelte';
	import RelativeTime from '#lib/components/common/RelativeTime.svelte';
	import { Skeleton } from '#lib/components/ui/skeleton/index.js';
	import Meter from '#lib/components/data/Meter.svelte';
	import { databaseQuery } from '#lib/features/databases/api.js';
	import { bytes, percent } from '#lib/features/fleet/units.js';
	import { formatNumber } from '#lib/i18n/format.js';
	import { m } from '#lib/paraglide/messages.js';
	import type { ResolvedPathname } from '$app/types';
	import { createQuery } from '@tanstack/svelte-query';

	/** The environment's database: its size against the quota, who is connected, its last backup. */
	let {
		databaseId,
		database
	}: {
		databaseId: string;
		/** The Database page, beside the title. */
		database: ResolvedPathname;
	} = $props();

	const query = createQuery(() => databaseQuery(databaseId));
	const data = $derived(query.data);
</script>

<Card title={m.today_stat_database()}>
	{#snippet actions()}
		<a
			href={database}
			class="rounded-sm text-[13px] text-gray-11 underline-offset-4 outline-none hover:text-foreground hover:underline focus-visible:ring-2 focus-visible:ring-ring"
		>
			{m.overview_next_open()}
		</a>
	{/snippet}
	{#if !data}
		<Skeleton class="h-20 w-full" />
	{:else}
		{@const size = data.size_bytes ?? 0}
		<div class="grid gap-4" data-testid="today-database-card">
			<Meter
				label={m.field_size()}
				used={bytes(size)}
				limit={bytes(data.quota_bytes)}
				share={percent(size, data.quota_bytes)}
				over={size > data.quota_bytes}
			/>
			<dl class="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-[13px]">
				<dt class="text-gray-11">{m.db_connections()}</dt>
				<dd class="text-right tabular-nums">{formatNumber(data.connections ?? 0)}</dd>
				<dt class="text-gray-11">{m.db_last_backup()}</dt>
				<dd class="text-right">
					{#if data.backup.last_backup_at}
						<RelativeTime iso={data.backup.last_backup_at} />
					{:else}
						<span class="text-gray-11">{m.db_backups_empty()}</span>
					{/if}
				</dd>
				<dt class="text-gray-11">Postgres</dt>
				<dd class="text-right tabular-nums">{data.postgres_version}</dd>
			</dl>
		</div>
	{/if}
</Card>
