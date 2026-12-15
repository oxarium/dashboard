<script lang="ts">
	import RelativeTime from '#lib/components/common/RelativeTime.svelte';
	import * as Table from '#lib/components/ui/table/index.js';
	import PlanPill from '#lib/features/platform/PlanPill.svelte';
	import { planName } from '#lib/features/platform/text.js';
	import { shortDate } from '#lib/i18n/format.js';
	import { amountText } from '#lib/features/admin/money.js';
	import { m } from '#lib/paraglide/messages.js';
	import { to } from '#lib/routes.js';
	import WorkspaceStatus from './WorkspaceStatus.svelte';
	import type { AdminWorkspace } from './api.js';

	/**
	 * Workspaces, a row each. `money`: the subscription's columns (period end, credit, the plan
	 * a payment is waiting for) in place of the counts.
	 */
	let { rows, money: showMoney = false }: { rows: AdminWorkspace[]; money?: boolean } = $props();
</script>

<div class="overflow-x-auto">
	<Table.Root>
		<Table.Header>
			<Table.Row class="hover:bg-transparent">
				<Table.Head>{m.field_name()}</Table.Head>
				<Table.Head class="hidden md:table-cell">{m.admin_col_owner()}</Table.Head>
				<Table.Head>{m.admin_col_plan()}</Table.Head>
				<Table.Head>{m.field_state()}</Table.Head>
				{#if showMoney}
					<Table.Head class="text-right">{m.admin_col_period_end()}</Table.Head>
					<Table.Head class="hidden text-right md:table-cell">{m.admin_col_credit()}</Table.Head>
				{:else}
					<Table.Head class="hidden text-right md:table-cell">{m.nav_members()}</Table.Head>
					<Table.Head class="hidden text-right md:table-cell">{m.nav_projects()}</Table.Head>
					<Table.Head class="hidden text-right lg:table-cell">{m.field_created()}</Table.Head>
				{/if}
			</Table.Row>
		</Table.Header>
		<Table.Body>
			{#each rows as ws (ws.id)}
				<Table.Row>
					<Table.Cell class="max-w-64">
						<a href={to.adminWorkspace(ws.id)} class="block truncate font-medium hover:underline">
							{ws.name}
						</a>
						<span class="block truncate font-mono text-xs text-gray-11">{ws.slug}</span>
					</Table.Cell>
					<Table.Cell class="hidden max-w-56 truncate text-gray-11 md:table-cell">
						{ws.owner?.email ?? ''}
					</Table.Cell>
					<Table.Cell>
						<PlanPill plan={ws.plan} />
						{#if ws.pending_plan}
							<span class="ml-1 text-xs text-gray-11">
								{m.admin_pending_plan({ plan: planName(ws.pending_plan) })}
							</span>
						{/if}
					</Table.Cell>
					<Table.Cell><WorkspaceStatus status={ws.status} /></Table.Cell>
					{#if showMoney}
						<Table.Cell class="text-right whitespace-nowrap tabular-nums">
							{ws.period_end ? shortDate(ws.period_end) : ''}
						</Table.Cell>
						<Table.Cell class="hidden text-right tabular-nums md:table-cell">
							{ws.credit > 0 ? amountText(ws.credit, ws.currency ?? 'IDR') : ''}
						</Table.Cell>
					{:else}
						<Table.Cell class="hidden text-right tabular-nums md:table-cell">
							{ws.members}
						</Table.Cell>
						<Table.Cell class="hidden text-right tabular-nums md:table-cell">
							{ws.projects}
						</Table.Cell>
						<Table.Cell class="hidden text-right text-gray-11 lg:table-cell">
							<RelativeTime iso={ws.created_at} />
						</Table.Cell>
					{/if}
				</Table.Row>
			{/each}
		</Table.Body>
	</Table.Root>
</div>
