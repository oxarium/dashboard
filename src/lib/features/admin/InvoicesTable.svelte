<script lang="ts">
	import StatePill from '#lib/components/common/StatePill.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Table from '#lib/components/ui/table/index.js';
	import { IN_CARD } from '#lib/components/data/table-in-card.js';
	import { minorMoney } from '#lib/i18n/format.js';
	import { m } from '#lib/paraglide/messages.js';
	import { to } from '#lib/routes.js';
	import { toast } from 'svelte-sonner';
	import ReasonDialog from './ReasonDialog.svelte';
	import { voidInvoice, type AdminInvoice, type PlatformInvoice } from './api.js';

	/**
	 * Platform invoices. An open one can be voided: its number typed and a reason, both kept in
	 * the audit log. Rows with their `workspace` (every workspace's list) show whose they are.
	 */
	let {
		rows,
		card = false
	}: { rows: (PlatformInvoice & Partial<Pick<AdminInvoice, 'workspace'>>)[]; card?: boolean } =
		$props();
	const workspaces = $derived(rows.some((r) => r.workspace));

	const STATUS: Record<PlatformInvoice['status'], ['ok' | 'waiting' | 'broken', () => string]> = {
		paid: ['ok', m.platform_invoice_paid],
		open: ['waiting', m.platform_invoice_open],
		void: ['broken', m.platform_invoice_void]
	};

	let voiding = $state<PlatformInvoice>();
	let open = $state(false);
</script>

<div class="overflow-x-auto">
	<!-- `card`: the table is the content of a `Card flush`. -->
	<Table.Root class={card ? IN_CARD : undefined}>
		<Table.Header>
			<Table.Row class="hover:bg-transparent">
				<Table.Head>{m.admin_col_number()}</Table.Head>
				{#if workspaces}<Table.Head>{m.field_workspace()}</Table.Head>{/if}
				<Table.Head class="hidden md:table-cell">{m.platform_month()}</Table.Head>
				<Table.Head class="text-right">{m.billing_col_amount()}</Table.Head>
				<Table.Head>{m.field_state()}</Table.Head>
				<Table.Head class="w-0"><span class="sr-only">{m.field_actions()}</span></Table.Head>
			</Table.Row>
		</Table.Header>
		<Table.Body>
			{#each rows as invoice (invoice.id)}
				{@const [tone, label] = STATUS[invoice.status]}
				<Table.Row>
					<Table.Cell class="font-mono text-xs whitespace-nowrap">{invoice.number}</Table.Cell>
					{#if workspaces}
						<Table.Cell class="max-w-56 truncate">
							<a href={to.adminWorkspace(invoice.workspace_id)} class="hover:underline">
								{invoice.workspace?.name ?? ''}
							</a>
						</Table.Cell>
					{/if}
					<Table.Cell class="hidden whitespace-nowrap md:table-cell">
						{invoice.month}
					</Table.Cell>
					<Table.Cell class="text-right whitespace-nowrap tabular-nums">
						{minorMoney(invoice.total, invoice.currency)}
					</Table.Cell>
					<Table.Cell><StatePill {tone}>{label()}</StatePill></Table.Cell>
					<Table.Cell class="text-right">
						{#if invoice.status === 'open'}
							<Button
								variant="ghost"
								size="sm"
								onclick={() => {
									voiding = invoice;
									open = true;
								}}
							>
								{m.admin_void()}
							</Button>
						{/if}
					</Table.Cell>
				</Table.Row>
			{/each}
		</Table.Body>
	</Table.Root>
</div>

{#if voiding}
	{@const invoice = voiding}
	<ReasonDialog
		bind:open
		title={m.admin_void_title({ number: invoice.number })}
		description={m.admin_void_what()}
		name={invoice.number}
		confirmLabel={m.admin_void()}
		onConfirm={async (reason) => {
			await voidInvoice(invoice, reason);
			toast.success(m.admin_voided({ number: invoice.number }));
		}}
	/>
{/if}
