<script lang="ts">
	import { goto } from '$app/navigation';
	import type { TableInfo } from '#lib/api/types.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Skeleton } from '#lib/components/ui/skeleton/index.js';
	import { formatNumber } from '#lib/i18n/format.js';
	import { m } from '#lib/paraglide/messages.js';
	import ChevronLeftIcon from '@lucide/svelte/icons/chevron-left';
	import ChevronRightIcon from '@lucide/svelte/icons/chevron-right';
	import RefreshCwIcon from '@lucide/svelte/icons/refresh-cw';
	import { createQuery, keepPreviousData } from '@tanstack/svelte-query';
	import { rowsQuery } from './api';
	import { consoleMemory } from './console.svelte';
	import { useDatabase } from './context.svelte';
	import DataGrid from './DataGrid.svelte';
	import { firstPage, nextPage, pageQuery, type PageStart, type Sort, type TableSpec } from './sql';
	import SqlError from './SqlError.svelte';

	/** Rows of one table or view, a page at a time, through generated read-only SQL. */
	let { schema, table }: { schema: string; table: TableInfo } = $props();
	const database = useDatabase();

	const PAGE = 100;
	const spec: TableSpec = $derived({
		schema,
		table: table.name,
		key: table.columns.filter((c) => c.primary_key).map((c) => c.name)
	});

	let sort = $state<Sort | null>(null);
	// Starts of the pages visited so far: "Previous" pops, "Next" pushes.
	let starts = $state<PageStart[]>([]);
	const start = $derived(starts.at(-1) ?? firstPage(spec, sort));
	const sql = $derived(pageQuery(spec, sort, start, PAGE));
	const readGate = $derived(database.gate('query_read'));

	const rows = createQuery(() => ({
		...rowsQuery(database.db.id, sql, PAGE + 1),
		enabled: readGate.allowed,
		placeholderData: keepPreviousData
	}));
	const result = $derived(rows.data);
	const shown = $derived(result ? result.rows.slice(0, PAGE) : []);
	const next = $derived(result ? nextPage(spec, start, result.columns, result.rows, PAGE) : null);
	const firstRow = $derived(
		start.mode === 'offset' ? start.offset + 1 : Math.max(0, starts.length - 1) * PAGE + 1
	);

	function toggleSort(column: string) {
		const current = sort?.column === column ? sort.direction : null;
		sort =
			current === null
				? { column, direction: 'asc' }
				: current === 'asc'
					? { column, direction: 'desc' }
					: null;
		starts = [];
	}

	function openInSql() {
		// pageQuery asks for one extra row; 99 gives a plain "LIMIT 100" in the editor.
		consoleMemory.setDraft(database.db.id, pageQuery(spec, sort, firstPage(spec, sort), 99));
		void goto(database.tab('sql'));
	}

	const KIND: Record<TableInfo['kind'], () => string> = {
		table: m.db_kind_table,
		view: m.db_kind_view,
		materialized_view: m.db_kind_materialized_view,
		partitioned_table: m.db_kind_partitioned_table
	};
</script>

<div class="grid min-w-0 gap-3">
	<div class="flex flex-wrap items-center gap-x-3 gap-y-2">
		<h2 class="min-w-0 truncate font-mono text-sm font-semibold" title="{schema}.{table.name}">
			{schema}.{table.name}
		</h2>
		<span class="text-xs text-gray-11">{KIND[table.kind]()}</span>
		{#if table.rows_estimate !== null}
			<span class="text-xs text-gray-11 tabular-nums">
				{m.db_rows_estimate({ count: formatNumber(table.rows_estimate) })}
			</span>
		{/if}
		<div class="ml-auto flex items-center gap-2">
			<Button
				variant="ghost"
				size="icon-sm"
				aria-label={m.db_refresh()}
				disabled={rows.isFetching}
				onclick={() => rows.refetch()}
			>
				<RefreshCwIcon aria-hidden="true" class={rows.isFetching ? 'animate-spin' : ''} />
			</Button>
			<Button variant="outline" size="sm" onclick={openInSql}>{m.db_open_in_sql()}</Button>
		</div>
	</div>

	<details class="rounded-xl border bg-surface text-sm">
		<summary class="cursor-pointer px-4 py-2 font-medium select-none">
			{m.db_columns()} <span class="text-gray-11 tabular-nums">({table.columns.length})</span>
		</summary>
		<ul class="divide-y border-t">
			{#each table.columns as column (column.name)}
				<li class="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 px-4 py-1.5">
					<span class="font-mono text-[13px] break-all">{column.name}</span>
					<span class="font-mono text-xs text-gray-11">{column.type}</span>
					{#if column.primary_key}
						<span class="text-xs text-warning-text">{m.db_column_pk()}</span>
					{/if}
					{#if column.nullable}
						<span class="text-xs text-gray-11">{m.db_column_nullable()}</span>
					{/if}
					{#if column.default}
						<span class="min-w-0 truncate font-mono text-xs text-gray-11" title={column.default}>
							= {column.default}
						</span>
					{/if}
				</li>
			{/each}
		</ul>
	</details>

	{#if !readGate.allowed}
		<p class="rounded-xl border border-dashed px-4 py-4 text-sm text-gray-11">{readGate.reason}</p>
	{:else if rows.isError && !result}
		<SqlError error={rows.error} {sql} />
	{:else if !result}
		<div class="grid gap-1" aria-busy="true">
			{#each { length: 8 } as _, i (i)}<Skeleton class="h-7" />{/each}
		</div>
	{:else}
		{#if rows.isError}<SqlError error={rows.error} {sql} />{/if}
		{#if shown.length === 0}
			<p class="rounded-xl border border-dashed px-4 py-4 text-sm text-gray-11">
				{m.db_rows_none()}
			</p>
		{:else}
			<DataGrid
				columns={result.columns}
				rows={shown}
				label="{schema}.{table.name}"
				firstRowNumber={firstRow}
				{sort}
				onsort={toggleSort}
				keyColumns={spec.key}
				class="h-[min(62vh,640px)] {rows.isPlaceholderData ? 'opacity-70' : ''}"
			/>
		{/if}
		<div class="flex items-center gap-2 text-sm">
			<span class="text-gray-11 tabular-nums" aria-live="polite">
				{#if shown.length > 0}
					{m.db_rows_range({
						from: formatNumber(firstRow),
						to: formatNumber(firstRow + shown.length - 1)
					})}
				{/if}
			</span>
			<div class="ml-auto flex gap-2">
				<Button
					variant="outline"
					size="sm"
					disabled={starts.length <= 1 || rows.isFetching}
					onclick={() => (starts = starts.slice(0, -1))}
				>
					<ChevronLeftIcon aria-hidden="true" />
					{m.db_page_previous()}
				</Button>
				<Button
					variant="outline"
					size="sm"
					disabled={!next || rows.isFetching}
					onclick={() => {
						if (!next) return;
						starts = [...(starts.length === 0 ? [start] : starts), next];
					}}
				>
					{m.db_page_next()}
					<ChevronRightIcon aria-hidden="true" />
				</Button>
			</div>
		</div>
	{/if}
</div>
