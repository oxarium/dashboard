<script lang="ts">
	import Card from '#lib/components/common/Card.svelte';
	import CopyButton from '#lib/components/common/CopyButton.svelte';
	import * as Table from '#lib/components/ui/table/index.js';
	import { formatNumber } from '#lib/i18n/format.js';
	import { m } from '#lib/paraglide/messages.js';
	import { closedToServer, closedToVisitors, type ClosedRow, type Rls } from './status';

	/**
	 * What the app's visitors, and its own server, reached at the source and do not reach here. It
	 * comes before the rest of the database's report: nothing failed for these, so only this says it.
	 */
	let { rls }: { rls: Rls } = $props();

	const lost = $derived((rls.lost?.tables ?? 0) + (rls.lost?.functions ?? 0));
	const visitors = $derived(closedToVisitors(rls));
	const server = $derived(closedToServer(rls));
	const schemas = $derived(rls.schemas_closed ?? []);
</script>

{#snippet list(rows: ClosedRow[])}
	<Table.Root>
		<Table.Header>
			<Table.Row class="hover:bg-transparent">
				<Table.Head>{m.field_name()}</Table.Head>
				<Table.Head>{m.field_reason()}</Table.Head>
				<Table.Head class="w-32"><span class="sr-only">{m.field_actions()}</span></Table.Head>
			</Table.Row>
		</Table.Header>
		<Table.Body>
			{#each rows as row, i (i)}
				<Table.Row>
					<Table.Cell class="w-full whitespace-normal">
						<span class="block font-mono text-[13px] break-words">{row.name}</span>
						{#if row.could}
							<span class="block font-mono text-[12.5px] break-words text-gray-11">
								{row.could}
							</span>
						{/if}
					</Table.Cell>
					<Table.Cell class="max-w-64 min-w-36 whitespace-normal">{row.why}</Table.Cell>
					<Table.Cell class="text-right">
						{#if row.sql}
							<CopyButton
								value={row.sql}
								label={m.import_copy_sql()}
								name={m.import_copy_sql_named({ name: row.name })}
							/>
						{/if}
					</Table.Cell>
				</Table.Row>
			{/each}
		</Table.Body>
	</Table.Root>
{/snippet}

<Card
	title={m.import_closed()}
	count={formatNumber(lost)}
	note={visitors.some((row) => row.sql) ? m.import_closed_note() : undefined}
	flush
>
	{#if visitors.length === 0}
		<p class="row text-sm text-gray-11">{m.import_closed_none()}</p>
	{:else}
		{@render list(visitors)}
	{/if}
	{#if schemas.length > 0}
		<p class="border-t border-line px-5 py-3 text-sm text-gray-11">
			{m.import_closed_schemas()}
			<span class="font-mono text-[13px]">{schemas.join(', ')}</span>
		</p>
	{/if}
</Card>

{#if server.length > 0}
	<Card
		title={m.import_closed_server()}
		count={formatNumber(rls.lost?.server ?? server.length)}
		flush
	>
		{@render list(server)}
	</Card>
{/if}
