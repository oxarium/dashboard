<script lang="ts">
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import QueryError from '#lib/components/common/QueryError.svelte';
	import { Input } from '#lib/components/ui/input/index.js';
	import { Skeleton } from '#lib/components/ui/skeleton/index.js';
	import { formatNumber } from '#lib/i18n/format.js';
	import { m } from '#lib/paraglide/messages.js';
	import { withQuery } from '#lib/routes.js';
	import { cn } from '#lib/utils.js';
	import EyeIcon from '@lucide/svelte/icons/eye';
	import LockIcon from '@lucide/svelte/icons/lock';
	import TableIcon from '@lucide/svelte/icons/table-2';
	import { createQuery } from '@tanstack/svelte-query';
	import { schemaQuery } from './api';
	import { useDatabase } from './context.svelte';
	import TableViewer from './TableViewer.svelte';

	/** Schemas and their tables on the left, the chosen table's rows on the right. */
	const database = useDatabase();
	const readGate = $derived(database.gate('query_read'));
	const schemas = createQuery(() => ({
		...schemaQuery(database.db.id),
		enabled: readGate.allowed
	}));

	let filter = $state('');
	const needle = $derived(filter.trim().toLowerCase());
	const visible = $derived(
		(schemas.data ?? [])
			.map((schema) => ({
				...schema,
				tables: needle
					? schema.tables.filter((t) => `${schema.name}.${t.name}`.toLowerCase().includes(needle))
					: schema.tables
			}))
			.filter((schema) => schema.tables.length > 0)
	);

	// The chosen table lives in the URL (?schema=…&table=…), so it survives a reload and can be shared.
	const wanted = $derived({
		schema: page.url.searchParams.get('schema'),
		table: page.url.searchParams.get('table')
	});
	const selected = $derived.by(() => {
		const all = schemas.data ?? [];
		if (wanted.schema && wanted.table) {
			const schema = all.find((s) => s.name === wanted.schema);
			const table = schema?.tables.find((t) => t.name === wanted.table);
			if (schema && table) return { schema: schema.name, table };
		}
		// Default: the first table of the first schema people own.
		const first =
			all.find((s) => !s.locked && s.tables.length > 0) ?? all.find((s) => s.tables.length > 0);
		return first ? { schema: first.name, table: first.tables[0] } : null;
	});

	function choose(schema: string, table: string) {
		void goto(withQuery(database.tab('tables'), { schema, table }), {
			replace: true,
			reset: false
		});
	}
</script>

{#if !readGate.allowed}
	<p class="rounded-xl border border-dashed px-4 py-6 text-center text-sm text-gray-11">
		{readGate.reason}
	</p>
{:else if schemas.isPending}
	<div class="grid gap-4 lg:grid-cols-[16rem_1fr]" aria-busy="true">
		<div class="grid content-start gap-1.5">
			{#each { length: 7 } as _, i (i)}<Skeleton class="h-7" />{/each}
		</div>
		<Skeleton class="h-96" />
	</div>
{:else if schemas.isError}
	<QueryError error={schemas.error} retry={() => schemas.refetch()} />
{:else if (schemas.data ?? []).every((s) => s.tables.length === 0)}
	<p class="rounded-xl border border-dashed px-4 py-6 text-center text-sm text-gray-11">
		{m.db_tables_empty()}
	</p>
{:else}
	<div class="grid min-w-0 gap-4 lg:grid-cols-[16rem_minmax(0,1fr)]">
		<nav aria-label={m.db_schemas()} class="grid min-w-0 content-start gap-3">
			<Input
				type="search"
				placeholder={m.db_tables_filter()}
				aria-label={m.db_tables_filter()}
				bind:value={filter}
				autocomplete="off"
				spellcheck={false}
			/>
			{#if visible.length === 0}
				<p class="px-1 text-sm text-gray-11">{m.db_tables_no_match()}</p>
			{/if}
			<div class="grid max-h-[65vh] content-start gap-3 overflow-y-auto pr-1">
				{#each visible as schema (schema.name)}
					<div class="grid gap-0.5">
						<p
							class="flex items-center gap-1.5 px-2 text-xs font-medium text-gray-11"
							data-tooltip={schema.locked ? m.db_schema_locked() : undefined}
						>
							{#if schema.locked}
								<LockIcon class="size-3" aria-hidden="true" />
							{/if}
							<span class="truncate font-mono">{schema.name}</span>
							{#if schema.locked}<span class="sr-only">({m.db_schema_locked()})</span>{/if}
						</p>
						<ul class="grid gap-0.5">
							{#each schema.tables as table (table.name)}
								{@const current =
									selected?.schema === schema.name && selected.table.name === table.name}
								<li>
									<button
										type="button"
										class={cn(
											'flex h-7 w-full min-w-0 items-center gap-2 rounded-md px-2 text-left text-[13px] outline-none hover:bg-gray-3 focus-visible:ring-2 focus-visible:ring-ring',
											current && 'bg-gray-4 font-medium'
										)}
										aria-current={current ? 'true' : undefined}
										onclick={() => choose(schema.name, table.name)}
									>
										{#if table.kind === 'view' || table.kind === 'materialized_view'}
											<EyeIcon class="size-3.5 shrink-0 text-gray-11" aria-hidden="true" />
										{:else}
											<TableIcon class="size-3.5 shrink-0 text-gray-11" aria-hidden="true" />
										{/if}
										<span class="min-w-0 truncate font-mono" title={table.name}>{table.name}</span>
										{#if table.rows_estimate !== null}
											<span class="ml-auto text-xs text-gray-10 tabular-nums">
												{formatNumber(table.rows_estimate)}
											</span>
										{/if}
									</button>
								</li>
							{/each}
						</ul>
					</div>
				{/each}
			</div>
		</nav>
		<div class="min-w-0">
			{#if selected}
				{#key `${selected.schema}\u0000${selected.table.name}`}
					<TableViewer schema={selected.schema} table={selected.table} />
				{/key}
			{:else}
				<p class="text-sm text-gray-11">{m.db_table_pick()}</p>
			{/if}
		</div>
	</div>
{/if}
