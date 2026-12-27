<script lang="ts">
	import Card from '#lib/components/common/Card.svelte';
	import * as Table from '#lib/components/ui/table/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { formatNumber } from '#lib/i18n/format.js';
	import { m } from '#lib/paraglide/messages.js';
	import AccessReport from './AccessReport.svelte';
	import type { ImportReport } from './api';
	import {
		countEntries,
		extensionGroups,
		extensionNote,
		policyGroups,
		rowsDiffer,
		tableTotals,
		unmetWhy
	} from './status';

	/** What was read from the Supabase database and what the preview got. */
	let {
		database,
		dataApi
	}: {
		database: NonNullable<ImportReport['database']>;
		/** Where the project's Data API is switched on: without it no rule comes along. */
		dataApi: string;
	} = $props();

	const SHOWN = 50;
	let showAll = $state(false);
	const totals = $derived(tableTotals(database));
	// Problems first: they are what the person has to look at.
	const tables = $derived([
		...totals.problems,
		...(database.tables ?? []).filter((t) => !totals.problems.includes(t))
	]);
	const extensions = $derived(extensionGroups(database.extensions));
	const policies = $derived(policyGroups(database.rls));
	const counts = $derived(database.rls?.policy_counts);
	const rlsTables = $derived(database.rls?.tables ?? []);
	const unmet = $derived(database.unmet ?? []);
	const objects = $derived(countEntries(database.objects));
	const failed = $derived(database.failed ?? []);
	const skipped = $derived(database.skipped ?? []);
</script>

<!-- An import from before the report counted this says nothing about it. -->
{#if database.rls?.lost}
	<AccessReport rls={database.rls} />
{/if}

<Card
	title={m.import_tables()}
	note={m.import_tables_summary({
		imported: formatNumber(totals.imported),
		total: formatNumber(totals.total),
		rows: formatNumber(totals.rows)
	})}
>
	<div class="grid gap-3">
		{#if database.committing}
			<p class="text-sm text-gray-11" role="status">{m.import_committing()}</p>
		{:else if !database.restored}
			<p class="text-sm text-gray-11" role="status">{m.import_not_restored_yet()}</p>
		{/if}
		{#if tables.length === 0}
			<p class="text-sm text-gray-11">{m.import_tables_none()}</p>
		{:else}
			<div>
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
						{kind}
					</span>{i < objects.length - 1 ? ', ' : ''}
				{/each}
			</p>
		{/if}
		{#if failed.length > 0}
			<details class="text-sm" open={failed.length <= 5}>
				<summary class="cursor-pointer py-2 font-medium select-none">
					{m.import_failed_statements()}
					<span class="text-gray-11 tabular-nums">({failed.length})</span>
				</summary>
				<p class="border-t border-line py-2 text-[13px] text-gray-11">
					{m.import_failed_statements_note()}
				</p>
				<ul class="rows">
					{#each failed as item, i (i)}
						<li class="grid gap-0.5 py-2">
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
			<details class="text-sm">
				<summary class="cursor-pointer py-2 font-medium select-none">
					{m.import_skipped_objects()}
					<span class="text-gray-11 tabular-nums">({skipped.length})</span>
				</summary>
				<ul class="rows">
					{#each skipped as item, i (i)}
						<li class="grid gap-0.5 py-2">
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
	</div>
</Card>

{#if (database.extensions ?? []).length > 0}
	<Card title={m.import_extensions()}>
		<div class="grid gap-3">
			<div class="grid gap-3 md:grid-cols-2">
				<div class="grid content-start gap-2">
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
				<div class="grid content-start gap-2">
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
		</div>
	</Card>
{/if}

{#if unmet.length > 0}
	<Card title={m.import_unmet()} count={formatNumber(unmet.length)} flush>
		<ul class="rows" aria-label={m.import_unmet()}>
			{#each unmet as item, i (i)}
				<li class="grid gap-0.5 px-5 py-3 text-sm">
					<code class="font-mono text-[13px] break-words">{item.name}</code>
					<span class="text-[13px] text-gray-11">{unmetWhy(item)}</span>
				</li>
			{/each}
		</ul>
	</Card>
{/if}

{#snippet policyList(list: typeof policies.rest)}
	<ul class="rows" aria-label={m.import_rls_policies()}>
		{#each list as policy, i (i)}
			<li class="grid gap-1 py-2.5 text-sm">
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
					{#if policy.status === 'not_needed'}
						<span class="text-[13px] text-gray-11">{m.import_rls_not_needed()}</span>
					{/if}
				</p>
				{#if policy.error}
					<p class="font-mono text-[12.5px] break-words text-danger-text">{policy.error}</p>
				{/if}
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
{/snippet}

<Card
	title={m.import_rls()}
	note={database.rls?.carried && counts && counts.total > 0
		? m.import_rls_came({
				created: formatNumber(counts.created),
				total: formatNumber(counts.total - counts.not_needed)
			})
		: undefined}
>
	<div class="grid gap-3">
		{#if policies.failed.length + policies.rest.length === 0 && rlsTables.length === 0}
			<p class="text-sm text-gray-11">{m.import_rls_none()}</p>
		{:else}
			{#if !database.rls?.carried}
				<div class="notice grid gap-2 text-sm">
					<p>
						{m.import_rls_api_off({
							policies: formatNumber(counts?.total ?? policies.rest.length),
							tables: formatNumber(rlsTables.length)
						})}
					</p>
					<div>
						<Button href={dataApi} size="sm" variant="outline">{m.import_rls_open_api()}</Button>
					</div>
				</div>
			{/if}
			{#if policies.failed.length > 0}
				{@render policyList(policies.failed)}
			{/if}
			{#if rlsTables.length > 0}
				<p class="text-sm">
					<span class="text-gray-11">{m.import_rls_tables()}</span>
					{#each rlsTables as name, i (name)}
						<code class="font-mono text-[13px]">{name}</code>{i < rlsTables.length - 1 ? ', ' : ''}
					{/each}
				</p>
			{/if}
			{#if policies.rest.length > 0}
				<details class="text-sm">
					<summary class="cursor-pointer py-2 font-medium select-none">
						{m.import_rls_policies()}
						<span class="text-gray-11 tabular-nums">({policies.rest.length})</span>
					</summary>
					{@render policyList(policies.rest)}
				</details>
			{/if}
		{/if}
		{#if (database.roles ?? []).length > 0}
			<details class="text-sm">
				<summary class="cursor-pointer py-2 font-medium select-none">{m.import_roles()}</summary>
				<ul class="rows">
					{#each database.roles ?? [] as role (role.source)}
						<li class="flex flex-wrap items-baseline gap-x-2 py-2">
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
	</div>
</Card>
