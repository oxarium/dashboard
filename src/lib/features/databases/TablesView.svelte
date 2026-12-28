<script lang="ts">
	import EmptyState from '#lib/components/common/EmptyState.svelte';
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import QueryError from '#lib/components/common/QueryError.svelte';
	import { Input } from '#lib/components/ui/input/index.js';
	import { Skeleton } from '#lib/components/ui/skeleton/index.js';
	import { formatNumber } from '#lib/i18n/format.js';
	import { m } from '#lib/paraglide/messages.js';
	import { withQuery } from '#lib/routes.js';
	import { cn } from '#lib/utils.js';
	import LockIcon from '@lucide/svelte/icons/lock';
	import { createQuery } from '@tanstack/svelte-query';
	import { schemaQuery } from './api';
	import { useDatabase } from './context.svelte';
	import TableViewer from './TableViewer.svelte';
	import CreateTableDialog from '#lib/features/data-api/CreateTableDialog.svelte';
	import { dataApiKeys, dataApiObjectsQuery, dataApiQuery } from '#lib/features/data-api/api.js';
	import { queryClient } from '#lib/api/query-client.js';
	import { objectStateDot, objectStateText } from '#lib/features/data-api/labels.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import PlusIcon from '@lucide/svelte/icons/plus';

	/** Schemas and their tables on the left, the chosen table's rows on the right. */
	const database = useDatabase();
	const readGate = $derived(database.gate('query_read'));
	const schemas = createQuery(() => ({
		...schemaQuery(database.db.id),
		enabled: readGate.allowed
	}));

	// The project's Data API: while it is on, every table says what callers may do with it.
	const projectId = $derived(database.db.kind === 'project' ? database.db.project_id : null);
	const environmentId = $derived(database.db.environment_id);
	const api = createQuery(() => ({
		...dataApiQuery(projectId ?? ''),
		enabled: Boolean(projectId) && readGate.allowed
	}));
	const objects = createQuery(() => ({
		...dataApiObjectsQuery(projectId ?? '', environmentId ?? ''),
		enabled: Boolean(projectId && environmentId && api.data?.enabled)
	}));
	const apiState = $derived(
		new Map(
			api.data?.enabled
				? (objects.data?.data ?? []).map((o) => [`${o.schema}\u0000${o.name}`, o] as const)
				: []
		)
	);
	const writeGate = $derived(database.gate('query_write'));
	let createOpen = $state(false);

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
		// Default: the first table people own. The platform's open by a click only.
		const first = all.find((s) => !s.locked && s.tables.length > 0);
		return first ? { schema: first.name, table: first.tables[0] } : null;
	});

	function choose(schema: string, table: string) {
		void goto(withQuery(database.tab('tables'), { schema, table }), {
			replace: true,
			reset: false
		});
	}
</script>

{#snippet noTables()}
	<div class="grid flex-1 place-items-center p-8">
		<EmptyState icon="database" title={m.db_tables_empty()}>
			{#snippet action()}
				{#if writeGate.allowed}
					<Button size="sm" onclick={() => (createOpen = true)}>{m.db_table_new()}</Button>
				{/if}
			{/snippet}
		</EmptyState>
	</div>
{/snippet}

<div class="fill lg:flex-row">
	{#if !readGate.allowed}
		<p class="px-(--edge) py-4 text-sm text-gray-11">{readGate.reason}</p>
	{:else if schemas.isPending}
		<div
			class="grid w-64 content-start gap-1.5 border-r py-3 pr-3 pl-(--edge) max-lg:hidden"
			aria-busy="true"
		>
			{#each { length: 7 } as _, i (i)}<Skeleton class="h-6" />{/each}
		</div>
	{:else if schemas.isError}
		<div class="flex-1 px-(--edge) py-4">
			<QueryError error={schemas.error} retry={() => schemas.refetch()} />
		</div>
	{:else if (schemas.data ?? []).every((s) => s.tables.length === 0)}
		{@render noTables()}
	{:else}
		<!-- A phone picks the table from a list of its own; the column needs the room it has not. -->
		<div class="border-b py-2 pr-3 pl-(--edge) lg:hidden">
			<select
				class="h-8 w-full rounded-md border border-input bg-sheet px-2 font-mono text-[13px] outline-none focus-visible:ring-2 focus-visible:ring-ring"
				aria-label={m.db_schemas()}
				value={selected ? `${selected.schema}\u0000${selected.table.name}` : ''}
				onchange={(event) => {
					const [schema, table] = event.currentTarget.value.split('\u0000');
					if (schema && table) choose(schema, table);
				}}
			>
				{#if !selected}
					<option value="" disabled>{m.db_tables_empty()}</option>
				{/if}
				{#each schemas.data ?? [] as schema (schema.name)}
					{#if schema.tables.length > 0}
						<optgroup label={schema.name}>
							{#each schema.tables as table (table.name)}
								<option value={`${schema.name}\u0000${table.name}`}>{table.name}</option>
							{/each}
						</optgroup>
					{/if}
				{/each}
			</select>
		</div>
		<nav aria-label={m.db_schemas()} class="hidden w-64 shrink-0 flex-col border-r lg:flex">
			<div class="flex items-center gap-1.5 border-b bg-gray-2 py-2.5 pr-3 pl-(--edge)">
				<Input
					type="search"
					placeholder={m.db_tables_filter()}
					aria-label={m.db_tables_filter()}
					bind:value={filter}
					autocomplete="off"
					spellcheck={false}
					class="w-full bg-sheet"
				/>
				<Button
					variant="outline"
					size="icon-sm"
					class="shrink-0 bg-sheet"
					aria-label={m.db_table_new()}
					data-tooltip={writeGate.allowed ? m.db_table_new() : writeGate.reason}
					disabled={!writeGate.allowed}
					onclick={() => (createOpen = true)}
				>
					<PlusIcon aria-hidden="true" />
				</Button>
			</div>
			<div class="grid min-h-0 flex-1 content-start gap-4 overflow-y-auto py-3">
				{#if visible.length === 0}
					<p class="pl-(--edge) text-sm text-gray-11">{m.db_tables_no_match()}</p>
				{/if}
				{#each visible as schema (schema.name)}
					<div class="grid">
						<p
							class="flex h-8 items-center gap-1.5 pr-3 pl-(--edge) text-xs font-semibold tracking-wide text-gray-11 uppercase"
							data-tooltip={schema.locked ? m.db_schema_locked() : undefined}
						>
							<span class="truncate">{schema.name}</span>
							{#if schema.locked}
								<LockIcon class="size-3 text-gray-11" aria-hidden="true" />
								<span class="sr-only">({m.db_schema_locked()})</span>
							{/if}
						</p>
						<ul class="grid">
							{#each schema.tables as table (table.name)}
								{@const current =
									selected?.schema === schema.name && selected.table.name === table.name}
								{@const view = table.kind === 'view' || table.kind === 'materialized_view'}
								{@const reach = apiState.get(`${schema.name}\u0000${table.name}`)}
								<li>
									<button
										type="button"
										class={cn(
											'flex h-9 w-full min-w-0 items-center gap-2 pr-3 pl-(--edge) text-left text-[13px] text-gray-11 outline-none hover:bg-gray-2 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset',
											current && 'bg-gray-3 font-medium text-foreground hover:bg-gray-3'
										)}
										aria-current={current ? 'true' : undefined}
										onclick={() => choose(schema.name, table.name)}
									>
										{#if reach}
											<span
												class={objectStateDot(reach)}
												data-tooltip={objectStateText(reach)}
												aria-hidden="true"
											></span>
										{/if}
										<span class="min-w-0 truncate font-mono" title={table.name}>{table.name}</span>
										{#if reach}<span class="sr-only">{objectStateText(reach)}</span>{/if}
										{#if view}<span class="shrink-0 font-normal">{m.db_kind_view()}</span>{/if}
										{#if table.rows_estimate !== null}
											<span class="ml-auto text-xs font-normal text-gray-11">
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
		{#if selected}
			{#key `${selected.schema}\u0000${selected.table.name}`}
				<TableViewer
					schema={selected.schema}
					table={selected.table}
					api={apiState.get(`${selected.schema}\u0000${selected.table.name}`)}
					realtime={api.data?.realtime === true}
				/>
			{/key}
		{:else}
			{@render noTables()}
		{/if}
	{/if}
</div>

{#if writeGate.allowed}
	<CreateTableDialog
		bind:open={createOpen}
		databaseId={database.db.id}
		apiOn={api.data?.enabled ?? false}
		autoRls={api.data?.auto_rls ?? true}
		serverBypassesRls={api.data?.server_bypasses_rls ?? null}
		schemas={(schemas.data ?? []).filter((schema) => !schema.locked).map((schema) => schema.name)}
		oncreated={(schema, table) => {
			if (projectId) void queryClient.invalidateQueries({ queryKey: dataApiKeys.all(projectId) });
			choose(schema, table);
		}}
	/>
{/if}
