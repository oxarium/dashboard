<script lang="ts">
	import * as Table from '#lib/components/ui/table/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { formatNumber } from '#lib/i18n/format.js';
	import { m } from '#lib/paraglide/messages.js';
	import ShieldAlertIcon from '@lucide/svelte/icons/shield-alert';
	import type { ImportReport } from './api';
	import { countEntries, extensionGroups, extensionNote, rowsDiffer, tableTotals } from './status';

	/** What was read from the Supabase database and what the preview got. */
	let { database }: { database: NonNullable<ImportReport['database']> } = $props();

	const SHOWN = 50;
	let showAll = $state(false);
	const totals = $derived(tableTotals(database));
	// Problems first: they are what the person has to look at.
	const tables = $derived([
		...totals.problems,
		...(database.tables ?? []).filter((t) => !totals.problems.includes(t))
	]);
	const extensions = $derived(extensionGroups(database.extensions));
	const policies = $derived(database.rls?.policies ?? []);
	const rlsTables = $derived(database.rls?.tables ?? []);
	const objects = $derived(countEntries(database.objects));
	const failed = $derived(database.failed ?? []);
	const skipped = $derived(database.skipped ?? []);
</script>

<section aria-labelledby="import-tables" class="grid gap-3">
	<div class="flex flex-wrap items-baseline gap-x-3 gap-y-1">
		<h2 id="import-tables" class="text-base font-semibold">{m.import_tables()}</h2>
		<span class="text-sm text-gray-11 tabular-nums">
			{m.import_tables_summary({
				imported: formatNumber(totals.imported),
				total: formatNumber(totals.total),
				rows: formatNumber(totals.rows)
			})}
		</span>
	</div>
	{#if database.committing}
		<p class="text-sm text-gray-11" role="status">{m.import_committing()}</p>
	{:else if !database.restored}
		<p class="text-sm text-gray-11" role="status">{m.import_not_restored_yet()}</p>
	{/if}
	{#if tables.length === 0}
		<p class="hollow px-4 py-6 text-center text-sm text-gray-11">{m.import_tables_none()}</p>
	{:else}
		<div class="overflow-hidden card">
			<Table.Root>
				<Table.Header>
					<Table.Row class="hover:bg-transparent">
						<Table.Head>{m.import_col_table()}</Table.Head>
						<Table.Head class="text-right">{m.import_col_rows_read()}</Table.Head>
						<Table.Head class="text-right">{m.import_col_rows_written()}</Table.Head>
						<Table.Head>{m.import_col_result()}</Table.Head>
					</Table.Row>
				</Table.Header>
				<Table.Body>
					{#each showAll ? tables : tables.slice(0, SHOWN) as table (`${table.schema}.${table.name}`)}
						{@const differs = rowsDiffer(table)}
						<Table.Row>
							<Table.Cell class="font-mono text-[13px]">{table.schema}.{table.name}</Table.Cell>
							<Table.Cell class="text-right tabular-nums">
								{table.rows_read == null ? '–' : formatNumber(table.rows_read)}
							</Table.Cell>
							<Table.Cell class="text-right tabular-nums">
								{table.rows_written == null ? '–' : formatNumber(table.rows_written)}
							</Table.Cell>
							<Table.Cell class="text-[13px]">
								{#if table.status !== 'imported'}
									<span class="text-danger-text">
										{table.status === 'skipped'
											? m.import_table_skipped()
											: m.import_table_failed()}
									</span>
									{#if table.error}
										<span class="block font-mono text-[12px] text-gray-11">{table.error}</span>
									{/if}
								{:else if differs}
									<span class="text-danger-text">
										{m.import_rows_differ({
											count: formatNumber(
												Math.abs((table.rows_read ?? 0) - (table.rows_written ?? 0))
											)
										})}
									</span>
								{:else if database.restored}
									<span class="text-success-text">{m.import_rows_match()}</span>
								{:else}
									<span class="text-gray-11">{m.import_rows_pending()}</span>
								{/if}
							</Table.Cell>
						</Table.Row>
					{/each}
				</Table.Body>
			</Table.Root>
		</div>
		{#if tables.length > SHOWN && !showAll}
			<div class="flex justify-center">
				<Button variant="outline" size="sm" onclick={() => (showAll = true)}>
					{m.import_show_all_tables({ count: formatNumber(tables.length) })}
				</Button>
			</div>
		{/if}
	{/if}
	{#if database.truncated}
		<p class="text-sm text-gray-11">{m.import_truncated()}</p>
	{/if}
	{#if objects.length > 0}
		<p class="text-sm text-gray-11">
			{m.import_objects_restored()}
			{#each objects as [kind, count], i (kind)}
				<span class="whitespace-nowrap">
					<span class="text-foreground tabular-nums">{formatNumber(count)}</span>
					{kind}{i < objects.length - 1 ? ',' : ''}
				</span>
			{/each}
		</p>
	{/if}
	{#if failed.length > 0}
		<details class="card text-sm" open={failed.length <= 5}>
			<summary class="cursor-pointer px-4 py-2 font-medium select-none">
				{m.import_failed_statements()}
				<span class="text-gray-11 tabular-nums">({failed.length})</span>
			</summary>
			<p class="border-t border-line px-4 py-2 text-[13px] text-gray-11">
				{m.import_failed_statements_note()}
			</p>
			<ul class="divide-y divide-line border-t border-line">
				{#each failed as item, i (i)}
					<li class="grid gap-0.5 px-4 py-2">
						<span>
							<span class="text-gray-11">{item.kind}</span>
							<code class="font-mono text-[13px]">{item.name}</code>
						</span>
						<span class="font-mono text-[12.5px] text-danger-text">{item.error}</span>
					</li>
				{/each}
			</ul>
		</details>
	{/if}
	{#if skipped.length > 0}
		<details class="card text-sm">
			<summary class="cursor-pointer px-4 py-2 font-medium select-none">
				{m.import_skipped_objects()}
				<span class="text-gray-11 tabular-nums">({skipped.length})</span>
			</summary>
			<ul class="divide-y divide-line border-t border-line">
				{#each skipped as item, i (i)}
					<li class="grid gap-0.5 px-4 py-2">
						<span>
							<span class="text-gray-11">{item.kind}</span>
							<code class="font-mono text-[13px]">{item.name}</code>
						</span>
						<span class="text-[13px] text-gray-11">{item.reason}</span>
					</li>
				{/each}
			</ul>
		</details>
	{/if}
</section>

{#if (database.extensions ?? []).length > 0}
	<section aria-labelledby="import-extensions" class="grid gap-3">
		<h2 id="import-extensions" class="text-base font-semibold">{m.import_extensions()}</h2>
		<div class="grid gap-3 md:grid-cols-2">
			<div class="grid content-start gap-2 card p-4">
				<h3 class="text-sm font-medium">{m.import_ext_carried()}</h3>
				{#if extensions.carried.length + extensions.waiting.length === 0}
					<p class="text-sm text-gray-11">{m.import_ext_none_carried()}</p>
				{:else}
					<ul class="grid gap-1.5 text-sm" aria-label={m.import_ext_carried()}>
						{#each [...extensions.carried, ...extensions.waiting] as ext (ext.name)}
							<li class="flex flex-wrap items-baseline gap-x-2">
								<code class="font-mono text-[13px]">{ext.name}</code>
								<span class="text-[13px] text-gray-11">{extensionNote(ext)}</span>
							</li>
						{/each}
					</ul>
				{/if}
			</div>
			<div class="grid content-start gap-2 card p-4">
				<h3 class="text-sm font-medium">{m.import_ext_missing()}</h3>
				{#if extensions.missing.length === 0}
					<p class="text-sm text-gray-11">{m.import_ext_none_missing()}</p>
				{:else}
					<ul class="grid gap-1.5 text-sm" aria-label={m.import_ext_missing()}>
						{#each extensions.missing as ext (ext.name)}
							<li class="flex flex-wrap items-baseline gap-x-2">
								<code class="font-mono text-[13px]">{ext.name}</code>
								<span class="text-[13px] text-gray-11">{extensionNote(ext)}</span>
							</li>
						{/each}
					</ul>
					<p class="text-[13px] text-gray-11">{m.import_ext_missing_note()}</p>
				{/if}
			</div>
		</div>
	</section>
{/if}

<section aria-labelledby="import-rls" class="grid gap-3">
	<h2 id="import-rls" class="text-base font-semibold">{m.import_rls()}</h2>
	{#if policies.length === 0 && rlsTables.length === 0}
		<p class="text-sm text-gray-11">{m.import_rls_none()}</p>
	{:else}
		<div
			class="grid gap-2 rounded-xl border border-warning-line bg-warning-subtle px-4 py-3 text-sm"
		>
			<p class="flex items-start gap-2 font-medium text-warning-text">
				<ShieldAlertIcon class="mt-0.5 size-4 shrink-0" aria-hidden="true" />
				{m.import_rls_not_carried({
					policies: formatNumber(policies.length),
					tables: formatNumber(rlsTables.length)
				})}
			</p>
			<p>{m.import_rls_why()}</p>
			<p class="font-medium">{m.import_rls_todo_title()}</p>
			<ul class="grid gap-1">
				<li>{m.import_rls_todo_backend()}</li>
				<li>{m.import_rls_todo_review()}</li>
			</ul>
		</div>
		{#if rlsTables.length > 0}
			<p class="text-sm">
				<span class="text-gray-11">{m.import_rls_tables()}</span>
				{#each rlsTables as name, i (name)}
					<code class="font-mono text-[13px]">{name}</code>{i < rlsTables.length - 1 ? ', ' : ''}
				{/each}
			</p>
		{/if}
		{#if policies.length > 0}
			<ul class="divide-y divide-line card" aria-label={m.import_rls_policies()}>
				{#each policies as policy, i (i)}
					<li class="grid gap-1 px-4 py-2.5 text-sm">
						<p class="flex flex-wrap items-baseline gap-x-2">
							<span class="font-medium">{policy.name}</span>
							<code class="font-mono text-[12.5px] text-gray-11">
								{policy.schema}.{policy.table}
							</code>
							<span class="text-[13px] text-gray-11">
								{m.import_rls_policy_meta({
									command: policy.command ?? '',
									roles: (policy.roles ?? []).join(', ')
								})}
							</span>
						</p>
						{#if policy.using}
							<p class="font-mono text-[12.5px] break-words">
								<span class="text-gray-11">using</span>
								{policy.using}
							</p>
						{/if}
						{#if policy.with_check}
							<p class="font-mono text-[12.5px] break-words">
								<span class="text-gray-11">with check</span>
								{policy.with_check}
							</p>
						{/if}
					</li>
				{/each}
			</ul>
		{/if}
	{/if}
	{#if (database.roles ?? []).length > 0}
		<details class="card text-sm">
			<summary class="cursor-pointer px-4 py-2 font-medium select-none">{m.import_roles()}</summary>
			<p class="border-t border-line px-4 py-2 text-[13px] text-gray-11">{m.import_roles_note()}</p>
			<ul class="divide-y divide-line border-t border-line">
				{#each database.roles ?? [] as role (role.source)}
					<li class="flex flex-wrap items-baseline gap-x-2 px-4 py-2">
						<code class="font-mono text-[13px]">{role.source}</code>
						<span aria-hidden="true">→</span>
						<span class="sr-only">{m.import_roles_mapped_to()}</span>
						<code class="font-mono text-[13px]">{role.mapped_to}</code>
						<span class="text-[13px] text-gray-11">
							{m.import_roles_grants({ count: formatNumber(role.grants ?? 0) })}
						</span>
					</li>
				{/each}
			</ul>
		</details>
	{/if}
</section>
