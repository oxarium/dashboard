<script lang="ts">
	import EmptyState from '#lib/components/common/EmptyState.svelte';
	import { ApiError } from '#lib/api/errors.js';
	import type { QueryResult } from '#lib/api/types.js';
	import ConfirmDialog from '#lib/components/common/ConfirmDialog.svelte';
	import Kbd from '#lib/components/common/Kbd.svelte';
	import RelativeTime from '#lib/components/common/RelativeTime.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { formatNumber } from '#lib/i18n/format.js';
	import { m } from '#lib/paraglide/messages.js';
	import { cn } from '#lib/utils.js';
	import PlayIcon from '@lucide/svelte/icons/play';
	import TriangleAlertIcon from '@lucide/svelte/icons/triangle-alert';
	import { toast } from 'svelte-sonner';
	import { runQuery } from './api';
	import { consoleMemory } from './console.svelte';
	import { useDatabase } from './context.svelte';
	import DataGrid from './DataGrid.svelte';
	import SqlEditor from './SqlEditor.svelte';
	import SqlError from './SqlError.svelte';
	import { positionToOffset } from './sql-errors';

	/**
	 * SQL console. Read-only unless write mode is turned on (on production only after a
	 * confirmation that names the environment). History stays in memory for this tab.
	 */
	const database = useDatabase();
	const db = $derived(database.db);

	const LIMITS = [500, 1000, 5000] as const;
	const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);
	const TIMEOUT_MS = 10_000;

	let sql = $state(consoleMemory.draft(database.db.id) ?? '');
	$effect(() => consoleMemory.setDraft(db.id, sql));

	let limit = $state<(typeof LIMITS)[number]>(1000);
	let write = $state(false);
	let confirmWrite = $state(false);
	let running = $state(false);
	let result = $state<QueryResult | null>(null);
	let error = $state<unknown>(null);
	/** What ran, and where in the editor it started (a selection can run on its own). */
	let ran = $state<{ sql: string; from: number; editor: string } | null>(null);
	let editor = $state<HTMLTextAreaElement | null>(null);

	const readGate = $derived(database.gate('query_read'));
	const writeGate = $derived(database.gate('query_write'));
	const history = $derived(consoleMemory.history(db.id));

	// The mark follows the statement only while the editor still holds the text that failed.
	const errorAt = $derived.by(() => {
		if (!ran || ran.editor !== sql) return null;
		if (!(error instanceof ApiError) || !error.postgres?.position) return null;
		return ran.from + positionToOffset(ran.sql, error.postgres.position);
	});

	async function run() {
		if (running || !readGate.allowed) return;
		const area = editor;
		const selected =
			area && area.selectionEnd > area.selectionStart
				? { text: sql.slice(area.selectionStart, area.selectionEnd), from: area.selectionStart }
				: null;
		const text = selected?.text ?? sql;
		if (!text.trim()) return;
		running = true;
		error = null;
		ran = { sql: text, from: selected?.from ?? 0, editor: sql };
		const asWrite = write;
		try {
			const change = await runQuery(db.id, {
				sql: text,
				read_only: !asWrite,
				max_rows: limit,
				timeout_ms: TIMEOUT_MS
			});
			if (change.kind === 'pending') {
				toast.info(m.db_change_pending());
				return;
			}
			result = change.value;
			consoleMemory.record(db.id, {
				sql: text,
				write: asWrite,
				ok: true,
				rows: change.value.row_count,
				durationMs: change.value.duration_ms
			});
		} catch (err) {
			error = err;
			result = null;
			consoleMemory.record(db.id, {
				sql: text,
				write: asWrite,
				ok: false,
				rows: null,
				durationMs: null
			});
			if (errorAt !== null && area) {
				area.focus();
				area.setSelectionRange(errorAt, errorAt);
			}
		} finally {
			running = false;
		}
	}

	function toggleWrite() {
		if (write) {
			write = false;
		} else if (database.production) {
			confirmWrite = true;
		} else {
			write = true;
		}
	}

	function load(entry: { sql: string }) {
		sql = entry.sql;
		editor?.focus();
	}
</script>

<!-- Three cards: what was run, the query, and what it returned. -->
<div class="fill cards gap-6 lg:flex-row">
	{#if !readGate.allowed}
		<p
			class="rounded-lg border border-line bg-sheet px-5 py-4 text-sm text-gray-11 shadow-(--elev-sm)"
		>
			{readGate.reason}
		</p>
	{:else}
		<section
			aria-labelledby="sql-history"
			data-card
			class="flex shrink-0 flex-col overflow-hidden rounded-lg border border-line bg-sheet shadow-(--elev-sm) max-lg:order-last max-lg:max-h-72 lg:w-64"
		>
			<div class="flex min-h-12 shrink-0 items-center gap-2 border-b border-line pr-3 pl-5">
				<h2 id="sql-history" class="text-[15px] font-semibold">{m.sql_history()}</h2>
				<span class="text-gray-11 tabular-nums">{history.length}</span>
				{#if history.length > 0}
					<Button
						variant="ghost"
						size="xs"
						class="ml-auto text-gray-11"
						onclick={() => consoleMemory.clearHistory(db.id)}
					>
						{m.sql_history_clear()}
					</Button>
				{/if}
			</div>
			{#if history.length === 0}
				<p class="px-5 py-4 text-[13px] text-gray-11">{m.sql_history_empty()}</p>
			{:else}
				<ul class="min-h-0 flex-1 overflow-y-auto p-3">
					{#each history as entry (entry.id)}
						<li>
							<button
								type="button"
								class="grid w-full min-w-0 gap-0.5 rounded-md px-2 py-1.5 text-left outline-none hover:bg-gray-3 focus-visible:ring-2 focus-visible:ring-ring"
								onclick={() => load(entry)}
							>
								<code class="truncate font-mono text-[12.5px]">{entry.sql}</code>
								<span class="flex items-center gap-1.5 text-xs text-gray-11">
									<span
										class={cn(
											'size-1.5 shrink-0 rounded-full',
											entry.ok ? 'bg-success-text' : 'bg-danger-text'
										)}
										aria-hidden="true"
									></span>
									<span class="sr-only">
										{entry.ok ? m.sql_history_ok() : m.sql_history_failed()}
									</span>
									<RelativeTime iso={new Date(entry.at).toISOString()} />
									{#if entry.write}
										<span class="text-warning-text">{m.sql_history_write()}</span>
									{/if}
								</span>
							</button>
						</li>
					{/each}
				</ul>
			{/if}
		</section>

		<div class="flex min-h-0 min-w-0 flex-1 flex-col gap-6">
			<section
				data-card
				aria-labelledby="sql-query"
				class="flex shrink-0 flex-col overflow-hidden rounded-lg border border-line bg-sheet shadow-(--elev-sm)"
			>
				<div
					class="flex min-h-12 flex-wrap items-center gap-x-4 gap-y-1 border-b border-line py-2 pr-3 pl-5"
				>
					<h2 id="sql-query" class="mr-2 text-[15px] font-semibold">{m.sql_query()}</h2>
					<label
						class={cn(
							'flex items-center gap-2 text-[13px]',
							writeGate.allowed ? 'cursor-pointer' : 'cursor-not-allowed opacity-60'
						)}
						data-tooltip={writeGate.reason}
					>
						<button
							type="button"
							role="switch"
							aria-checked={write}
							aria-label={writeGate.allowed
								? m.sql_write_mode()
								: `${m.sql_write_mode()}. ${writeGate.reason}`}
							aria-disabled={!writeGate.allowed}
							class={cn(
								'relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-colors outline-none focus-visible:ring-3 focus-visible:ring-ring/50',
								write ? 'border-warning-text bg-warning-text' : 'border-line-strong bg-gray-4'
							)}
							onclick={() => writeGate.allowed && toggleWrite()}
						>
							<span
								class={cn(
									'inline-block size-3.5 rounded-full bg-white shadow-sm transition-transform',
									write ? 'translate-x-4' : 'translate-x-0.5'
								)}
							></span>
						</button>
						<span aria-hidden="true">{m.sql_write_mode()}</span>
					</label>
					<label class="flex items-center gap-2 text-[13px] text-gray-11">
						{m.sql_row_limit()}
						<select
							onchange={(event) => (limit = Number(event.currentTarget.value) as typeof limit)}
							class="h-7 rounded-md border border-line-strong bg-surface px-1.5 text-[13px] text-foreground tabular-nums"
						>
							{#each LIMITS as option (option)}
								<option value={option} selected={option === limit}>{formatNumber(option)}</option>
							{/each}
						</select>
					</label>
					<span class="ml-auto hidden text-xs text-gray-11 sm:inline">
						<Kbd>{isMac ? '⌘' : 'Ctrl'}</Kbd>
						<Kbd>Enter</Kbd>
					</span>
					<Button size="sm" class="max-sm:ml-auto" onclick={run} disabled={running || !sql.trim()}>
						<PlayIcon aria-hidden="true" />
						{running ? m.sql_running() : m.sql_run()}
					</Button>
				</div>

				{#if write}
					<p
						class="flex items-center gap-2 border-b border-warning-line bg-warning-subtle px-4 py-2 text-[13px] text-warning-text"
						role="status"
					>
						<TriangleAlertIcon class="size-4 shrink-0" aria-hidden="true" />
						{m.sql_write_banner({ env: database.label })}
					</p>
				{/if}

				<SqlEditor
					flat
					bind:value={sql}
					bind:element={editor}
					{errorAt}
					onrun={run}
					describedby={error ? 'sql-error-region' : undefined}
				/>
			</section>

			<section
				data-card
				aria-labelledby="sql-results"
				class="flex min-h-64 min-w-0 flex-1 flex-col overflow-hidden rounded-lg border border-line bg-sheet shadow-(--elev-sm)"
			>
				<div class="flex min-h-12 flex-wrap items-center gap-x-3 border-b border-line pr-3 pl-5">
					<h2 id="sql-results" class="text-[15px] font-semibold">{m.sql_results()}</h2>
				</div>
				<div id="sql-error-region" aria-live="polite">
					{#if error}
						<div class="p-5"><SqlError {error} sql={ran?.sql} /></div>
					{:else if result}
						<p
							class="flex min-h-10 flex-wrap items-center gap-x-3 gap-y-1 border-b border-line px-5 py-2 text-[13px] text-gray-11"
							data-testid="sql-summary"
						>
							<span class="font-mono text-[12.5px] text-foreground">{result.command_tag}</span>
							<span class="tabular-nums">
								{m.sql_rows({ count: formatNumber(result.row_count) })}
							</span>
							<span class="tabular-nums">
								{m.sql_duration({ ms: formatNumber(result.duration_ms) })}
							</span>
							{#if result.truncated}
								<span class="flex items-center gap-1.5 text-warning-text">
									<TriangleAlertIcon class="size-3.5 shrink-0" aria-hidden="true" />
									{m.sql_truncated({ count: formatNumber(result.rows.length) })}
								</span>
							{/if}
						</p>
					{/if}
				</div>

				{#if result && !error}
					{#if result.columns.length === 0 || result.rows.length === 0}
						<div class="grid flex-1 place-items-center p-8">
							<EmptyState icon="database" title={m.sql_no_rows()} />
						</div>
					{:else}
						<DataGrid
							columns={result.columns}
							rows={result.rows}
							label={m.grid_label()}
							class="min-h-64 flex-1"
						/>
					{/if}
				{:else if !error}
					<div class="grid flex-1 place-items-center p-8">
						<EmptyState icon="database" title={m.sql_results_empty()} />
					</div>
				{/if}
			</section>
		</div>
	{/if}
</div>

<ConfirmDialog
	bind:open={confirmWrite}
	title={m.sql_write_title({ env: database.label })}
	description={m.sql_write_body({ env: database.label })}
	confirmLabel={m.sql_write_turn_on()}
	onConfirm={() => {
		write = true;
		return Promise.resolve();
	}}
/>
