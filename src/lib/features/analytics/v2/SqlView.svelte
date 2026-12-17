<script lang="ts">
	import Card from '#lib/components/common/Card.svelte';
	import EmptyState from '#lib/components/common/EmptyState.svelte';
	import Kbd from '#lib/components/common/Kbd.svelte';
	import { toastFailure } from '#lib/components/common/failure-toast.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import DataGrid from '#lib/features/databases/DataGrid.svelte';
	import SqlEditor from '#lib/features/databases/SqlEditor.svelte';
	import { formatNumber } from '#lib/i18n/format.js';
	import { m } from '#lib/paraglide/messages.js';
	import PlayIcon from '@lucide/svelte/icons/play';
	import { SQL_LIMITS, SqlRefused, runSql, type SqlAnswer } from './api';

	/** One read-only SELECT over this environment's `events`, within the limits it shows. */
	let { environmentId }: { environmentId: string } = $props();

	let sql = $state(
		'SELECT name, count(*) AS events, count(DISTINCT visitor_id) AS visitors\nFROM events\nWHERE "at" > now() - INTERVAL 7 DAY\nGROUP BY name\nORDER BY events DESC\nLIMIT 20'
	);
	let running = $state(false);
	let answer = $state<SqlAnswer | null>(null);
	let refused = $state<SqlRefused | null>(null);
	const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);

	async function run() {
		if (running || sql.trim() === '') return;
		running = true;
		refused = null;
		try {
			answer = await runSql(environmentId, sql);
		} catch (error) {
			if (error instanceof SqlRefused) refused = error;
			else toastFailure(error);
		} finally {
			running = false;
		}
	}

	const REFUSAL: Record<SqlRefused['code'], () => string> = {
		not_read_only: m.av2_sql_not_read_only,
		invalid: m.av2_sql_invalid,
		too_large: m.av2_sql_too_large
	};
	const columns = $derived((answer?.columns ?? []).map((name) => ({ name, type: '' })));
	// JSON values (`props`) and lists come back as they are: shown as their JSON text.
	const rows = $derived(
		(answer?.rows ?? []).map((row) =>
			row.map((value) =>
				value !== null && typeof value === 'object' ? JSON.stringify(value) : value
			)
		)
	);
</script>

<div class="grid gap-6">
	<Card title={m.av2_sql_title()} flush>
		{#snippet actions()}
			<span class="hidden text-xs text-gray-11 sm:inline">
				<Kbd>{isMac ? '⌘' : 'Ctrl'}</Kbd>
				<Kbd>↵</Kbd>
			</span>
		{/snippet}
		<SqlEditor bind:value={sql} onrun={run} disabled={running} flat />
		<div class="flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-line px-4 py-2.5">
			<ul class="flex flex-wrap gap-x-3 gap-y-1 text-[13px] text-gray-11" data-testid="sql-limits">
				<li>{m.av2_sql_limit_read_only()}</li>
				<li>{m.av2_sql_limit_seconds({ seconds: SQL_LIMITS.seconds })}</li>
				<li>{m.av2_sql_limit_rows({ rows: formatNumber(SQL_LIMITS.rows) })}</li>
				<li>{m.av2_sql_limit_size({ size: SQL_LIMITS.mebibytes })}</li>
				<li>{m.av2_sql_limit_flush()}</li>
			</ul>
			<Button class="ml-auto" onclick={run} disabled={running || sql.trim() === ''}>
				<PlayIcon />
				{running ? m.av2_sql_running() : m.av2_sql_run()}
			</Button>
		</div>
	</Card>

	{#if refused || answer}
		<Card title={m.av2_sql_result()} flush>
			{#if refused}
				<div class="grid gap-1 bg-danger-subtle px-5 py-3 text-sm last:rounded-b-lg" role="alert">
					<p class="font-medium text-danger-text">{REFUSAL[refused.code]()}</p>
					{#if refused.detail}
						<pre
							class="font-mono text-[12.5px] whitespace-pre-wrap text-gray-11">{refused.detail}</pre>
					{/if}
				</div>
			{:else if answer}
				{#if answer.row_count === 0}
					<div class="px-5 py-2"><EmptyState title={m.av2_sql_no_rows()} /></div>
				{:else}
					<DataGrid {columns} {rows} label={m.av2_sql_result()} />
				{/if}
				<p
					class="flex min-h-11 items-center border-t border-line px-5 py-2.5 text-[13px] text-gray-11"
					data-testid="sql-summary"
				>
					{m.av2_sql_summary({
						rows: formatNumber(answer.row_count),
						ms: formatNumber(answer.duration_ms)
					})}
				</p>
			{/if}
		</Card>
	{/if}
</div>
