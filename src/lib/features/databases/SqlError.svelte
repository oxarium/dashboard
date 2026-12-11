<script lang="ts">
	import { ApiError, describeError } from '#lib/api/errors.js';
	import { m } from '#lib/paraglide/messages.js';
	import OctagonXIcon from '@lucide/svelte/icons/octagon-x';
	import { lineColumn, sqlErrorText } from './sql-errors';

	/**
	 * A failed statement: our sentence (what to do), the SQLSTATE and where, then the database's
	 * own message as plain text. Anything that is not `query_failed` shows the usual copy.
	 */
	let { error, sql }: { error: unknown; sql?: string } = $props();

	const postgres = $derived(
		error instanceof ApiError && error.code === 'query_failed' ? error.postgres : undefined
	);
	const where = $derived(
		postgres?.position && sql !== undefined ? lineColumn(sql, postgres.position) : null
	);
</script>

<div
	class="grid gap-1.5 rounded-xl border border-danger/30 bg-danger-subtle px-4 py-3 text-sm text-danger-text"
	role="alert"
	data-testid="sql-error"
>
	<p class="flex items-start gap-2 font-medium">
		<OctagonXIcon class="mt-0.5 size-4 shrink-0" aria-hidden="true" />
		{postgres ? sqlErrorText(postgres.sqlstate) : describeError(error)}
	</p>
	{#if postgres}
		<p class="flex flex-wrap gap-x-3 pl-6 font-mono text-[12.5px]">
			{#if postgres.sqlstate}<span>SQLSTATE {postgres.sqlstate}</span>{/if}
			{#if where}<span>{m.sql_error_at({ line: where.line, column: where.column })}</span>{/if}
		</p>
		{#if postgres.message}
			<!-- The database's own words about the user's own statement: text, never markup. -->
			<p class="pl-6 font-mono text-[12.5px] break-words whitespace-pre-wrap text-foreground">
				{postgres.message}
			</p>
		{/if}
	{/if}
</div>
