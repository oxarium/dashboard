<script lang="ts">
	import type { QueryResult, QueryValue } from '#lib/api/types.js';
	import CopyButton from '#lib/components/common/CopyButton.svelte';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import { formatNumber } from '#lib/i18n/format.js';
	import { m } from '#lib/paraglide/messages.js';
	import { cn } from '#lib/utils.js';
	import ArrowDownIcon from '@lucide/svelte/icons/arrow-down';
	import ArrowUpIcon from '@lucide/svelte/icons/arrow-up';
	import KeyRoundIcon from '@lucide/svelte/icons/key-round';
	import type { Sort } from './sql';
	import { cellView, columnWidth, inspectorText, type CellView } from './values';

	/**
	 * Query results. Only the rows in view are in the DOM (fixed row height), columns get a width
	 * once per result (no measuring), the header and row numbers stay in place while scrolling.
	 * Keyboard: arrows, Home/End, Page Up/Down, Enter opens the value, Ctrl/Cmd+C copies it.
	 * Values are always rendered as text. With `onrowselect` a click or Enter selects the whole
	 * row (the caller shows it beside the grid) instead of opening one value.
	 */
	let {
		columns,
		rows,
		label,
		firstRowNumber = 1,
		sort = null,
		onsort,
		keyColumns = [],
		flat = false,
		selected = null,
		onrowselect,
		class: className = ''
	}: {
		columns: QueryResult['columns'];
		rows: QueryValue[][];
		label: string;
		/** Number shown for the first row (pages of the table viewer start later). */
		firstRowNumber?: number;
		sort?: Sort | null;
		onsort?: (column: string) => void;
		keyColumns?: readonly string[];
		/** No frame of its own: the grid runs to the edges of what holds it. */
		flat?: boolean;
		/** Index of the row that is open beside the grid. */
		selected?: number | null;
		onrowselect?: (row: number) => void;
		class?: string;
	} = $props();

	const ROW = 30;
	const HEADER = 40;
	const OVERSCAN = 6;
	const uid = $props.id();

	const widths = $derived.by(() => {
		const sample = rows.slice(0, 60);
		return columns.map((column, c) =>
			columnWidth(
				column.name,
				column.type,
				sample.map((row) => cellView(row[c] ?? null, column.type))
			)
		);
	});
	const gutter = $derived(Math.max(44, String(firstRowNumber + rows.length).length * 8 + 20));
	const template = $derived(`${gutter}px ${widths.map((w) => `${w}px`).join(' ')}`);
	const totalWidth = $derived(gutter + widths.reduce((sum, w) => sum + w, 0));

	let viewport = $state<HTMLDivElement | null>(null);
	let grid = $state<HTMLDivElement | null>(null);
	let scrollTop = $state(0);
	let height = $state(400);
	const start = $derived(Math.max(0, Math.floor(scrollTop / ROW) - OVERSCAN));
	const end = $derived(Math.min(rows.length, Math.ceil((scrollTop + height) / ROW) + OVERSCAN));
	const visible = $derived(rows.slice(start, end));

	// Active cell for keyboard use; focus stays on the grid (aria-activedescendant).
	let active = $state({ row: 0, col: 0 });
	let focused = $state(false);
	$effect(() => {
		// A new result starts at the top left.
		void rows;
		void columns;
		active = { row: 0, col: 0 };
		if (viewport) viewport.scrollTop = 0;
	});

	const cellId = (row: number, col: number) => `${uid}-r${row}-c${col}`;
	const numeric = (view: CellView) => view.kind === 'number';

	function reveal(row: number, col: number) {
		if (!viewport) return;
		const top = row * ROW;
		const bottom = top + ROW;
		const inner = viewport.clientHeight - HEADER;
		if (top < viewport.scrollTop) viewport.scrollTop = top;
		else if (bottom > viewport.scrollTop + inner) viewport.scrollTop = bottom - inner;
		const left = gutter + widths.slice(0, col).reduce((sum, w) => sum + w, 0);
		const right = left + (widths[col] ?? 0);
		if (left - gutter < viewport.scrollLeft) viewport.scrollLeft = left - gutter;
		else if (right > viewport.scrollLeft + viewport.clientWidth) {
			viewport.scrollLeft = right - viewport.clientWidth;
		}
	}

	function move(row: number, col: number) {
		const next = {
			row: Math.min(Math.max(0, row), rows.length - 1),
			col: Math.min(Math.max(0, col), columns.length - 1)
		};
		active = next;
		reveal(next.row, next.col);
		// While a row is open beside the grid, it follows the keys.
		if (selected !== null && next.row !== selected) onrowselect?.(next.row);
	}

	let inspecting = $state<{ row: number; col: number } | null>(null);
	let inspectOpen = $state(false);
	function inspect(row: number, col: number) {
		if (onrowselect) return onrowselect(row);
		inspecting = { row, col };
		inspectOpen = true;
	}

	async function copyActive() {
		const value = rows[active.row]?.[active.col];
		if (value === undefined) return;
		try {
			// Plain text only, and only on an explicit key press.
			await navigator.clipboard.writeText(cellView(value, columns[active.col].type).full);
		} catch {
			// Clipboard refused (permissions); nothing else to do.
		}
	}

	function onkeydown(event: KeyboardEvent) {
		if (rows.length === 0 || columns.length === 0) return;
		const page = Math.max(1, Math.floor((height - HEADER) / ROW) - 1);
		const { row, col } = active;
		const mod = event.ctrlKey || event.metaKey;
		switch (event.key) {
			case 'ArrowDown':
				move(row + 1, col);
				break;
			case 'ArrowUp':
				move(row - 1, col);
				break;
			case 'ArrowRight':
				move(row, col + 1);
				break;
			case 'ArrowLeft':
				move(row, col - 1);
				break;
			case 'PageDown':
				move(row + page, col);
				break;
			case 'PageUp':
				move(row - page, col);
				break;
			case 'Home':
				move(mod ? 0 : row, 0);
				break;
			case 'End':
				move(mod ? rows.length - 1 : row, columns.length - 1);
				break;
			case 'Enter':
				inspect(row, col);
				break;
			case 'c':
			case 'C':
				if (!mod || window.getSelection()?.toString()) return;
				void copyActive();
				break;
			default:
				return;
		}
		event.preventDefault();
	}

	const inspected = $derived(
		inspecting && columns[inspecting.col]
			? {
					column: columns[inspecting.col],
					text: inspectorText(
						rows[inspecting.row]?.[inspecting.col] ?? null,
						columns[inspecting.col].type
					),
					number: firstRowNumber + inspecting.row
				}
			: null
	);
</script>

<div
	bind:this={viewport}
	bind:clientHeight={height}
	class={cn('relative overflow-auto', !flat && 'card', className)}
	onscroll={(event) => (scrollTop = event.currentTarget.scrollTop)}
>
	<div
		bind:this={grid}
		role="grid"
		tabindex="0"
		aria-label={label}
		aria-rowcount={rows.length + 1}
		aria-colcount={columns.length}
		aria-activedescendant={focused && rows.length > 0 ? cellId(active.row, active.col) : undefined}
		class="relative outline-none"
		style:width="{totalWidth}px"
		style:height="{HEADER + rows.length * ROW}px"
		onfocus={() => (focused = true)}
		onblur={() => (focused = false)}
		{onkeydown}
	>
		<div
			role="row"
			aria-rowindex={1}
			class="sticky top-0 z-20 grid border-b bg-gray-2"
			style:grid-template-columns={template}
			style:height="{HEADER}px"
		>
			<div class="sticky left-0 z-10 border-r bg-gray-2" aria-hidden="true"></div>
			{#each columns as column, c (c)}
				{@const isKey = keyColumns.includes(column.name)}
				{@const sorted = sort?.column === column.name ? sort.direction : null}
				<div
					role="columnheader"
					aria-colindex={c + 1}
					aria-sort={sorted === 'asc' ? 'ascending' : sorted === 'desc' ? 'descending' : undefined}
					class="flex min-w-0 items-stretch border-r last:border-r-0"
				>
					{#if onsort}
						<button
							type="button"
							tabindex="-1"
							class="flex min-w-0 flex-1 flex-col justify-center px-2 text-left hover:bg-gray-3"
							aria-label={m.db_sort_by({ column: column.name })}
							onclick={() => onsort(column.name)}
						>
							{@render head(column, isKey, sorted)}
						</button>
					{:else}
						<div class="flex min-w-0 flex-1 flex-col justify-center px-2">
							{@render head(column, isKey, sorted)}
						</div>
					{/if}
				</div>
			{/each}
		</div>

		<div style:transform="translateY({start * ROW}px)">
			{#each visible as row, i (start + i)}
				{@const r = start + i}
				<div
					role="row"
					aria-rowindex={r + 2}
					aria-selected={selected === r ? true : undefined}
					class={cn(
						'grid border-b border-line/60',
						selected === r ? 'bg-gray-3' : 'hover:bg-gray-2'
					)}
					style:grid-template-columns={template}
					style:height="{ROW}px"
				>
					<div
						class="sticky left-0 z-10 flex items-center justify-end border-r bg-gray-1 px-2 text-xs text-gray-10 tabular-nums"
						aria-hidden="true"
					>
						{firstRowNumber + r}
					</div>
					{#each columns as column, c (c)}
						{@const view = cellView(row[c] ?? null, column.type)}
						{@const isActive = active.row === r && active.col === c}
						<!-- Keys are handled once by the grid (aria-activedescendant), not per cell. -->
						<!-- svelte-ignore a11y_click_events_have_key_events -->
						<div
							role="gridcell"
							tabindex="-1"
							id={cellId(r, c)}
							aria-colindex={c + 1}
							aria-selected={isActive}
							class={cn(
								'truncate border-r px-2 font-mono text-[12.5px] leading-[30px] last:border-r-0',
								numeric(view) && 'text-right tabular-nums',
								view.kind === 'null' && 'text-gray-10 italic',
								view.kind === 'bytes' && 'text-gray-11',
								isActive && focused && 'outline-2 -outline-offset-2 outline-ring',
								isActive && selected !== r && 'bg-gray-3/70'
							)}
							onclick={() => {
								active = { row: r, col: c };
								grid?.focus({ preventScroll: true });
								onrowselect?.(r);
							}}
							ondblclick={() => inspect(r, c)}
						>
							{view.text}
						</div>
					{/each}
				</div>
			{/each}
		</div>
	</div>
</div>

{#snippet head(
	column: QueryResult['columns'][number],
	isKey: boolean,
	sorted: 'asc' | 'desc' | null
)}
	<span class="flex min-w-0 items-center gap-1 text-[12.5px] font-medium">
		{#if isKey}
			<KeyRoundIcon class="size-3 shrink-0 text-gray-11" aria-hidden="true" />
			<span class="sr-only">{m.db_column_pk()}</span>
		{/if}
		<span class="truncate font-mono">{column.name}</span>
		{#if sorted === 'asc'}
			<ArrowUpIcon class="size-3 shrink-0" aria-hidden="true" />
		{:else if sorted === 'desc'}
			<ArrowDownIcon class="size-3 shrink-0" aria-hidden="true" />
		{/if}
	</span>
	<span class="truncate font-mono text-[11px] text-gray-11">{column.type}</span>
{/snippet}

{#if !onrowselect}
	<Dialog.Root bind:open={inspectOpen}>
		<Dialog.Content class="sm:max-w-2xl">
			{#if inspected}
				<Dialog.Header>
					<Dialog.Title class="font-mono text-base wrap-anywhere">
						{m.grid_inspect_title({
							column: inspected.column.name,
							row: formatNumber(inspected.number)
						})}
					</Dialog.Title>
					<Dialog.Description class="font-mono">{inspected.column.type}</Dialog.Description>
				</Dialog.Header>
				<pre
					class="max-h-[60vh] overflow-auto rounded-lg border bg-gray-2 p-3 font-mono text-[12.5px] leading-5 break-all whitespace-pre-wrap"
					data-testid="cell-inspector">{inspected.text}</pre>
				<Dialog.Footer>
					<CopyButton value={inspected.text} label={m.grid_copy_value()} />
				</Dialog.Footer>
			{/if}
		</Dialog.Content>
	</Dialog.Root>
{/if}
