<script lang="ts">
	import { queryClient } from '#lib/api/query-client.js';
	import Card from '#lib/components/common/Card.svelte';
	import ConfirmDialog from '#lib/components/common/ConfirmDialog.svelte';
	import QueryError from '#lib/components/common/QueryError.svelte';
	import RowsSkeleton from '#lib/components/common/RowsSkeleton.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Table from '#lib/components/ui/table/index.js';
	import type { Gate } from '#lib/features/databases/permissions.js';
	import { dbKeys } from '#lib/features/databases/keys.js';
	import { m } from '#lib/paraglide/messages.js';
	import { createQuery } from '@tanstack/svelte-query';
	import { toast } from 'svelte-sonner';
	import { dataApiAdviceQuery, dataApiKeys, type DataApiAdvice } from './api';
	import { ADVICE_LEVEL, adviceText } from './labels';
	import { runStatements } from './sql';

	/**
	 * Findings about this environment's policies, views and functions, errors first. Each says what
	 * it found; next to it the fix, which shows its SQL before it runs. A finding with no fix needs
	 * a person to decide.
	 */
	let {
		projectId,
		environmentId,
		databaseId,
		gate,
		serverBypassesRls
	}: {
		projectId: string;
		environmentId: string;
		databaseId: string;
		gate: Gate;
		/** Whether the app's own server skips RLS: if not, closing a table closes it to the app too. */
		serverBypassesRls: boolean | null;
	} = $props();

	/** What running a fix does, said before it runs. */
	const EFFECT: Partial<Record<DataApiAdvice['rule'], () => string>> = {
		table_without_rls: m.data_api_fix_effect_rls,
		open_against_rules: m.data_api_fix_effect_rls,
		partition_without_rls: m.data_api_fix_effect_rls,
		policy_calls_auth_per_row: m.data_api_fix_effect_per_row,
		policy_column_without_index: m.data_api_fix_effect_index,
		no_policy_for_server: m.data_api_fix_effect_server_policy
	};
	const closesToServer = (rule: DataApiAdvice['rule']) =>
		(rule === 'table_without_rls' ||
			rule === 'partition_without_rls' ||
			rule === 'open_against_rules') &&
		serverBypassesRls !== true;

	const advice = createQuery(() => dataApiAdviceQuery(projectId, environmentId));
	const where = (a: DataApiAdvice) => `${a.schema}.${a.object}${a.policy ? ` · ${a.policy}` : ''}`;

	let fixing = $state<DataApiAdvice>();
	let fixOpen = $state(false);
	function start(a: DataApiAdvice) {
		fixing = a;
		fixOpen = true;
	}
</script>

<Card
	title={m.data_api_advice()}
	count={advice.data && advice.data.length > 0 ? String(advice.data.length) : undefined}
	flush
>
	{#if advice.isPending}
		<RowsSkeleton rows={3} columns={3} />
	{:else if advice.isError}
		<div class="p-5"><QueryError error={advice.error} retry={() => advice.refetch()} /></div>
	{:else if (advice.data ?? []).length === 0}
		<p class="row text-sm text-gray-11">{m.data_api_advice_none()}</p>
	{:else}
		<Table.Root>
			<Table.Header>
				<Table.Row class="hover:bg-transparent">
					<Table.Head class="hidden w-32 sm:table-cell">{m.data_api_col_level()}</Table.Head>
					<Table.Head>{m.data_api_col_finding()}</Table.Head>
					<Table.Head class="sm:w-36"><span class="sr-only">{m.field_actions()}</span></Table.Head>
				</Table.Row>
			</Table.Header>
			<Table.Body>
				{#each advice.data ?? [] as item, i (i)}
					{@const level = ADVICE_LEVEL[item.level]}
					<Table.Row data-testid="advice-{item.rule}">
						<Table.Cell class="hidden sm:table-cell">
							<span class="inline-flex items-center gap-2 whitespace-nowrap">
								<span class={level.dot} aria-hidden="true"></span>
								{level.label()}
							</span>
						</Table.Cell>
						<!-- The finding is a sentence: it wraps in a half-width card rather than widen it. On a
						     phone its level is above it, so that the way to fix it stays in sight. -->
						<Table.Cell class="w-full whitespace-normal">
							<span class="flex items-center gap-2 pb-0.5 text-sm text-gray-11 sm:hidden">
								<span class={level.dot} aria-hidden="true"></span>
								{level.label()}
							</span>
							<span class="block">{adviceText(item)}</span>
							<span class="block font-mono text-[12.5px] wrap-anywhere text-gray-11">
								{where(item)}
							</span>
						</Table.Cell>
						<Table.Cell class="text-right">
							{#if item.fix}
								<Button
									variant="outline"
									size="sm"
									disabled={!gate.allowed}
									data-tooltip={gate.allowed ? undefined : gate.reason}
									aria-label={m.data_api_fix_named({ name: where(item) })}
									onclick={() => start(item)}
								>
									{m.data_api_fix()}
								</Button>
							{:else}
								<span class="text-[13px] text-gray-11">{m.data_api_fix_decide()}</span>
							{/if}
						</Table.Cell>
					</Table.Row>
				{/each}
			</Table.Body>
		</Table.Root>
	{/if}
</Card>

{#if fixing?.fix}
	{@const item = fixing}
	{@const sql = fixing.fix}
	<ConfirmDialog
		bind:open={fixOpen}
		tone="default"
		title={adviceText(item)}
		confirmLabel={m.data_api_fix_run()}
		onConfirm={async () => {
			const outcome = await runStatements(databaseId, [sql]);
			void queryClient.invalidateQueries({ queryKey: dataApiKeys.all(projectId) });
			void queryClient.invalidateQueries({ queryKey: dbKeys.schema(databaseId) });
			toast.success(outcome === 'pending' ? m.db_change_pending() : m.data_api_fixed());
		}}
	>
		{@const effect = EFFECT[item.rule]}
		{#if effect}<p class="text-sm" data-testid="advice-effect">{effect()}</p>{/if}
		{#if closesToServer(item.rule)}
			<p class="text-sm text-warning-text" data-testid="advice-server-warning">
				{m.data_api_fix_effect_rls_server()}
			</p>
		{/if}
		<pre
			class="overflow-x-auto rounded-md bg-gray-2 px-3 py-2 font-mono text-[12.5px] whitespace-pre-wrap"
			data-testid="advice-sql">{sql}</pre>
	</ConfirmDialog>
{/if}
