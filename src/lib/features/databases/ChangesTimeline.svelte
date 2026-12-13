<script lang="ts">
	import type {
		AnnotationKind,
		DatabaseAnnotation,
		MaintenanceWindow,
		MetricsRange
	} from '#lib/api/types.js';
	import QueryError from '#lib/components/common/QueryError.svelte';
	import RelativeTime from '#lib/components/common/RelativeTime.svelte';
	import RowsSkeleton from '#lib/components/common/RowsSkeleton.svelte';
	import { formatNumber } from '#lib/i18n/format.js';
	import { m } from '#lib/paraglide/messages.js';
	import { cn } from '#lib/utils.js';
	import ArchiveIcon from '@lucide/svelte/icons/archive';
	import ArrowRightLeftIcon from '@lucide/svelte/icons/arrow-right-left';
	import DatabaseBackupIcon from '@lucide/svelte/icons/database-backup';
	import FileCodeIcon from '@lucide/svelte/icons/file-code';
	import HistoryIcon from '@lucide/svelte/icons/history';
	import MemoryStickIcon from '@lucide/svelte/icons/memory-stick';
	import RotateCwIcon from '@lucide/svelte/icons/rotate-cw';
	import SlidersHorizontalIcon from '@lucide/svelte/icons/sliders-horizontal';
	import SunriseIcon from '@lucide/svelte/icons/sunrise';
	import TriangleAlertIcon from '@lucide/svelte/icons/triangle-alert';
	import { createQuery } from '@tanstack/svelte-query';
	import type { Component } from 'svelte';
	import { annotationsQuery } from './api';
	import { windowLabel } from './maintenance';

	/**
	 * What changed a database's behaviour (#34): the markers its graphs will carry once the
	 * metrics API is built, as a list until then. Newest first.
	 */
	let { databaseId }: { databaseId: string } = $props();

	const RANGES = ['24h', '7d', '30d'] as const satisfies readonly MetricsRange[];
	type Range = (typeof RANGES)[number];
	const RANGE_LABEL: Record<Range, () => string> = {
		'24h': m.analytics_range_24h,
		'7d': m.analytics_range_7d,
		'30d': m.analytics_range_30d
	};
	const SHOWN = 8;

	let range = $state<Range>('7d');
	let all = $state(false);
	const annotations = createQuery(() => annotationsQuery(databaseId, range));
	const newest = $derived([...(annotations.data ?? [])].reverse());
	const shown = $derived(all ? newest : newest.slice(0, SHOWN));

	const KIND: Record<AnnotationKind, { label: () => string; icon: Component; tone?: string }> = {
		settings: { label: m.db_change_settings, icon: SlidersHorizontalIcon },
		restart: { label: m.db_change_restart, icon: RotateCwIcon },
		oom: { label: m.db_change_oom, icon: MemoryStickIcon, tone: 'text-danger-text' },
		wake: { label: m.db_change_wake, icon: SunriseIcon },
		move: { label: m.db_change_move, icon: ArrowRightLeftIcon },
		restore: { label: m.db_change_restore, icon: HistoryIcon },
		backup: { label: m.db_change_backup, icon: DatabaseBackupIcon },
		migration: { label: m.db_change_migration, icon: FileCodeIcon },
		failure: { label: m.db_change_failure, icon: TriangleAlertIcon, tone: 'text-danger-text' },
		archive: { label: m.db_change_archive, icon: ArchiveIcon }
	};

	type Change = { from?: unknown; to?: unknown };
	const isChange = (value: unknown): value is Change =>
		typeof value === 'object' && value !== null && ('from' in value || 'to' in value);

	/** "Statement timeout: 30 s → 60 s" for the settings people can read; others stay in the summary. */
	function settingChanges(annotation: DatabaseAnnotation): string[] {
		if (annotation.kind !== 'settings') return [];
		const lines: string[] = [];
		for (const [name, value] of Object.entries(annotation.detail as Record<string, unknown>)) {
			if (!isChange(value)) continue;
			if (name === 'statement_timeout_ms') {
				const seconds = (ms: unknown) =>
					typeof ms === 'number' ? `${formatNumber(ms / 1000)} s` : '—';
				lines.push(
					m.db_changes_from_to({
						name: m.db_statement_timeout(),
						from: seconds(value.from),
						to: seconds(value.to)
					})
				);
			} else if (name === 'maintenance_window') {
				const window = (w: unknown) => windowLabel(w as MaintenanceWindow | null);
				lines.push(
					m.db_changes_from_to({
						name: m.db_window(),
						from: window(value.from),
						to: window(value.to)
					})
				);
			}
		}
		return lines;
	}
</script>

<section aria-labelledby="db-changes" class="grid gap-3">
	<div class="flex flex-wrap items-end gap-3">
		<div class="grid min-w-0 flex-1 gap-0.5">
			<h2 id="db-changes" class="text-sm font-semibold">{m.db_changes()}</h2>
			<p class="text-xs text-gray-11">{m.db_changes_body()}</p>
		</div>
		<fieldset>
			<legend class="sr-only">{m.analytics_range()}</legend>
			<div class="inline-flex gap-0.5 rounded-[11px] well p-[3px]">
				{#each RANGES as option (option)}
					<label
						class={cn(
							'inline-flex h-7 cursor-pointer items-center rounded-lg border border-transparent px-3 text-[13px] text-gray-11 transition-colors hover:text-foreground has-focus-visible:ring-2 has-focus-visible:ring-ring',
							range === option &&
								'border-line bg-card font-medium text-foreground shadow-[var(--elev-xs),var(--edge)]'
						)}
					>
						<input
							type="radio"
							name="db-changes-range-{databaseId}"
							value={option}
							checked={range === option}
							class="sr-only"
							onchange={() => {
								range = option;
								all = false;
							}}
						/>
						{RANGE_LABEL[option]()}
					</label>
				{/each}
			</div>
		</fieldset>
	</div>

	{#if annotations.isPending}
		<RowsSkeleton rows={3} columns={2} />
	{:else if annotations.isError}
		<QueryError error={annotations.error} retry={() => annotations.refetch()} />
	{:else if newest.length === 0}
		<p class="card px-4 py-3 text-sm text-gray-11">{m.db_changes_empty()}</p>
	{:else}
		<ol class="divide-y card" data-testid="db-changes">
			{#each shown as annotation, index (`${annotation.at}-${index}`)}
				{@const kind = KIND[annotation.kind]}
				{@const Icon = kind.icon}
				<li class="flex items-start gap-3 px-4 py-2.5 text-sm">
					<Icon class={cn('mt-0.5 size-4 shrink-0 text-gray-11', kind.tone)} aria-hidden="true" />
					<div class="grid min-w-0 flex-1 gap-0.5">
						<p class="break-words">
							<span class="font-medium">{kind.label()}</span>
							<span class="text-gray-11">· {annotation.summary}</span>
						</p>
						{#each settingChanges(annotation) as line (line)}
							<p class="text-xs text-gray-11 tabular-nums">{line}</p>
						{/each}
					</div>
					<RelativeTime iso={annotation.at} class="shrink-0 text-xs text-gray-11" />
				</li>
			{/each}
		</ol>
		{#if !all && newest.length > SHOWN}
			<button
				type="button"
				class="justify-self-start text-sm text-accent-text hover:underline"
				onclick={() => (all = true)}
			>
				{m.db_changes_more({ count: formatNumber(newest.length) })}
			</button>
		{/if}
	{/if}
</section>
