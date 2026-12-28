<script lang="ts">
	import { dataApiKeys, type DataApiObject } from '#lib/features/data-api/api.js';
	import { isUnprotected, objectStateDot, objectStateText } from '#lib/features/data-api/labels.js';
	import { ident, runStatements } from '#lib/features/data-api/sql.js';
	import { queryClient } from '#lib/api/query-client.js';
	import { toastFailure } from '#lib/components/common/failure-toast.js';
	import Switch from '#lib/components/common/Switch.svelte';
	import { cn } from '#lib/utils.js';
	import EmptyState from '#lib/components/common/EmptyState.svelte';
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import type { TableInfo } from '#lib/api/types.js';
	import CopyButton from '#lib/components/common/CopyButton.svelte';
	import Inspector from '#lib/components/common/Inspector.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Skeleton } from '#lib/components/ui/skeleton/index.js';
	import { formatNumber } from '#lib/i18n/format.js';
	import { m } from '#lib/paraglide/messages.js';
	import { withQuery } from '#lib/routes.js';
	import ChevronLeftIcon from '@lucide/svelte/icons/chevron-left';
	import ChevronRightIcon from '@lucide/svelte/icons/chevron-right';
	import RefreshCwIcon from '@lucide/svelte/icons/refresh-cw';
	import { createQuery, keepPreviousData } from '@tanstack/svelte-query';
	import { toast } from 'svelte-sonner';
	import { rowsQuery } from './api';
	import { consoleMemory } from './console.svelte';
	import { useDatabase } from './context.svelte';
	import DataGrid from './DataGrid.svelte';
	import { firstPage, nextPage, pageQuery, type PageStart, type Sort, type TableSpec } from './sql';
	import SqlError from './SqlError.svelte';
	import { inspectorText } from './values';

	/**
	 * Rows of one table or view, a page at a time, through generated read-only SQL. Choosing a
	 * row opens it beside the grid, every column under the other; the address holds which
	 * (`?row=`, its number in the table as shown).
	 */
	let {
		schema,
		table,
		api,
		realtime = false
	}: {
		schema: string;
		table: TableInfo;
		/** What the project's Data API lets callers do with it; absent while the API is off. */
		api?: DataApiObject | undefined;
		/** The project has Realtime on, so each table says whether its changes are told. */
		realtime?: boolean;
	} = $props();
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

	// The open row. Its number counts from the first row of the table as sorted, so it only
	// names a row of the page in view; turning the page or sorting closes it.
	const rowNumber = $derived(Number(page.url.searchParams.get('row') ?? NaN));
	const selected = $derived(
		Number.isInteger(rowNumber) && rowNumber >= firstRow && rowNumber < firstRow + shown.length
			? rowNumber - firstRow
			: null
	);
	const openRow = $derived(selected === null || !result ? null : (shown[selected] ?? null));
	function selectRow(index: number | null) {
		const query: Record<string, string> = { schema, table: table.name };
		if (index !== null) query.row = String(firstRow + index);
		// Opening adds a step to the history (Back closes it); moving to another row does not.
		void goto(withQuery(database.tab('tables'), query), {
			replace: index !== null && selected !== null,
			reset: false
		});
	}
	function turn(next: PageStart[]) {
		starts = next;
		if (selected !== null) selectRow(null);
	}

	function toggleSort(column: string) {
		const current = sort?.column === column ? sort.direction : null;
		sort =
			current === null
				? { column, direction: 'asc' }
				: current === 'asc'
					? { column, direction: 'desc' }
					: null;
		turn([]);
	}

	function openInSql() {
		// pageQuery asks for one extra row; 99 gives a plain "LIMIT 100" in the editor.
		consoleMemory.setDraft(database.db.id, pageQuery(spec, sort, firstPage(spec, sort), 99));
		void goto(database.tab('sql'));
	}

	const writeGate = $derived(database.gate('query_write'));
	let publishing = $state(false);
	/** Why its changes cannot be told, if they cannot: without a key nobody knows which row it was. */
	const unheard = $derived(
		!writeGate.allowed
			? writeGate.reason
			: spec.key.length === 0 && !api?.realtime
				? m.data_api_realtime_needs_key()
				: undefined
	);
	async function publish(on: boolean) {
		publishing = true;
		try {
			const outcome = await runStatements(database.db.id, [
				`alter publication supabase_realtime ${on ? 'add' : 'drop'} table ${ident(schema)}.${ident(table.name)};`
			]);
			await queryClient.invalidateQueries({
				queryKey: dataApiKeys.all(database.db.project_id ?? '')
			});
			toast.success(outcome === 'pending' ? m.db_change_pending() : m.data_api_saved());
		} catch (error) {
			toastFailure(error);
		} finally {
			publishing = false;
		}
	}

	const KIND: Record<TableInfo['kind'], () => string> = {
		table: m.db_kind_table,
		view: m.db_kind_view,
		materialized_view: m.db_kind_materialized_view,
		partitioned_table: m.db_kind_partitioned_table
	};
</script>

<div class="flex min-h-96 min-w-0 flex-1 flex-col lg:min-h-0">
	<div class="flex min-h-12 flex-wrap items-center gap-x-3 gap-y-1 border-b py-2 pr-3 pl-5">
		<h2 class="min-w-0 truncate font-mono text-[15px] font-semibold" title="{schema}.{table.name}">
			{schema}.{table.name}
		</h2>
		<span class="text-xs text-gray-11">{KIND[table.kind]()}</span>
		{#if table.rows_estimate !== null}
			<span class="text-xs text-gray-11 tabular-nums">
				{m.db_rows_estimate({ count: formatNumber(table.rows_estimate) })}
			</span>
		{/if}
		{#if api}
			<span
				class={cn(
					'inline-flex items-center gap-1.5 text-xs',
					isUnprotected(api) ? 'text-red' : 'text-gray-11'
				)}
				data-testid="table-api-state"
			>
				<span class={objectStateDot(api)} aria-hidden="true"></span>
				{m.data_api()}: {objectStateText(api)}
			</span>
			{#if api.state === 'no_policy'}
				<span class="text-xs text-gray-11">{m.data_api_no_policy_line()}</span>
			{/if}
		{/if}
		<div class="ml-auto flex items-center gap-1">
			{#if realtime && api && api.realtime !== null}
				<span class="mr-2 flex items-center gap-2 text-xs text-gray-11">
					<span id="table-realtime">{m.data_api_realtime()}</span>
					<Switch
						checked={api.realtime}
						labelledby="table-realtime"
						disabled={publishing || Boolean(unheard)}
						reason={unheard}
						onchange={publish}
					/>
				</span>
			{/if}
			<Button
				variant="ghost"
				size="icon-sm"
				aria-label={m.db_refresh()}
				disabled={rows.isFetching}
				onclick={() => rows.refetch()}
			>
				<RefreshCwIcon aria-hidden="true" class={rows.isFetching ? 'animate-spin' : ''} />
			</Button>
			<Button variant="ghost" size="sm" onclick={openInSql}>{m.db_open_in_sql()}</Button>
		</div>
	</div>

	<details class="border-b text-[13px]">
		<summary class="cursor-pointer px-5 py-2.5 text-gray-11 select-none hover:text-foreground">
			{m.db_columns()}
			{table.columns.length}
		</summary>
		<!-- svelte-ignore a11y_no_noninteractive_tabindex (a scrolling region takes the keyboard) -->
		<ul
			class="max-h-56 divide-y overflow-y-auto border-t outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
			tabindex="0"
		>
			{#each table.columns as column (column.name)}
				<li class="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 px-5 py-2">
					<span class="font-mono text-[13px] break-all">{column.name}</span>
					<span class="font-mono text-xs text-gray-11">{column.type}</span>
					{#if column.primary_key}
						<span class="text-xs text-gray-11">{m.db_column_pk()}</span>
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
		<p class="px-5 py-4 text-sm text-gray-11">{readGate.reason}</p>
	{:else if rows.isError && !result}
		<div class="p-4"><SqlError error={rows.error} {sql} /></div>
	{:else if !result}
		<div class="grid flex-1 content-start gap-1 p-4" aria-busy="true">
			{#each { length: 8 } as _, i (i)}<Skeleton class="h-7" />{/each}
		</div>
	{:else}
		{#if rows.isError}<div class="border-b p-4"><SqlError error={rows.error} {sql} /></div>{/if}
		{#if shown.length === 0}
			<div class="grid flex-1 place-items-center p-8">
				<EmptyState icon="database" title={m.db_rows_none()} />
			</div>
		{:else}
			<DataGrid
				columns={result.columns}
				rows={shown}
				label="{schema}.{table.name}"
				firstRowNumber={firstRow}
				{sort}
				onsort={toggleSort}
				keyColumns={spec.key}
				{selected}
				onrowselect={selectRow}
				class="min-h-0 flex-1 {rows.isPlaceholderData ? 'opacity-70' : ''}"
			/>
		{/if}
		<div class="flex h-11 shrink-0 items-center gap-2 border-t pr-3 pl-5 text-[13px]">
			<span class="text-gray-11 tabular-nums" aria-live="polite">
				{#if shown.length > 0}
					{m.db_rows_range({
						from: formatNumber(firstRow),
						to: formatNumber(firstRow + shown.length - 1)
					})}
				{/if}
			</span>
			<div class="ml-auto flex gap-1">
				<Button
					variant="ghost"
					size="sm"
					disabled={starts.length <= 1 || rows.isFetching}
					onclick={() => turn(starts.slice(0, -1))}
				>
					<ChevronLeftIcon aria-hidden="true" />
					{m.db_page_previous()}
				</Button>
				<Button
					variant="ghost"
					size="sm"
					disabled={!next || rows.isFetching}
					onclick={() => {
						if (!next) return;
						turn([...(starts.length === 0 ? [start] : starts), next]);
					}}
				>
					{m.db_page_next()}
					<ChevronRightIcon aria-hidden="true" />
				</Button>
			</div>
		</div>
	{/if}
</div>

{#if openRow && result && selected !== null}
	<Inspector
		title={m.db_row_title({ row: formatNumber(firstRow + selected) })}
		onclose={() => selectRow(null)}
	>
		<dl class="grid gap-4">
			{#each result.columns as column, c (c)}
				{@const text = inspectorText(openRow[c] ?? null, column.type)}
				{@const empty = (openRow[c] ?? null) === null}
				<div class="grid min-w-0 gap-1">
					<dt class="flex items-baseline gap-2">
						<span class="font-mono text-[13px] font-medium break-all">{column.name}</span>
						<span class="font-mono text-xs text-gray-11">{column.type}</span>
						{#if spec.key.includes(column.name)}
							<span class="text-xs text-gray-11">{m.db_column_pk()}</span>
						{/if}
					</dt>
					<dd class="flex min-w-0 items-start gap-1">
						<pre
							class={[
								'max-h-48 min-w-0 flex-1 overflow-auto font-mono text-[13px] leading-5 break-all whitespace-pre-wrap',
								empty && 'text-gray-11 italic'
							]}>{text}</pre>
						{#if !empty}<CopyButton value={text} variant="ghost" size="icon-sm" />{/if}
					</dd>
				</div>
			{/each}
		</dl>
	</Inspector>
{/if}
