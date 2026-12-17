<script lang="ts">
	import Monogram from '#lib/components/common/Monogram.svelte';
	import RelativeTime from '#lib/components/common/RelativeTime.svelte';
	import StatePill from '#lib/components/common/StatePill.svelte';
	import * as Table from '#lib/components/ui/table/index.js';
	import { IN_CARD } from '#lib/components/data/table-in-card.js';
	import { minorMoney } from '#lib/i18n/format.js';
	import { m } from '#lib/paraglide/messages.js';
	import { to } from '#lib/routes.js';
	import type { AdminPayment } from './api.js';

	/** Platform payments, newest first. `workspace`: show whose they are. */
	let {
		rows,
		workspace = true,
		card = false
	}: { rows: AdminPayment[]; workspace?: boolean; card?: boolean } = $props();

	const KIND: Record<AdminPayment['kind'], () => string> = {
		creation: m.admin_pay_creation,
		renewal: m.admin_pay_renewal,
		upgrade: m.admin_pay_upgrade,
		add_on: m.admin_pay_add_on,
		credit: m.admin_pay_credit
	};
	const STATUS: Record<AdminPayment['status'], ['ok' | 'waiting' | 'broken', () => string]> = {
		paid: ['ok', m.admin_pay_paid],
		pending: ['waiting', m.admin_pay_pending],
		expired: ['broken', m.admin_pay_expired]
	};
</script>

<div class="overflow-x-auto">
	<!-- `card`: the table is the content of a `Card flush`. -->
	<Table.Root class={card ? IN_CARD : undefined}>
		<Table.Header>
			<Table.Row class="hover:bg-transparent">
				{#if workspace}<Table.Head>{m.field_workspace()}</Table.Head>{/if}
				<Table.Head>{m.field_kind()}</Table.Head>
				<Table.Head class="text-right">{m.billing_col_amount()}</Table.Head>
				<Table.Head>{m.field_state()}</Table.Head>
				<Table.Head class="hidden text-right md:table-cell">{m.field_created()}</Table.Head>
			</Table.Row>
		</Table.Header>
		<Table.Body>
			{#each rows as payment (payment.id)}
				{@const [tone, label] = payment.review
					? (['waiting', m.admin_pay_review] as const)
					: STATUS[payment.status]}
				<Table.Row>
					{#if workspace}
						<Table.Cell class="max-w-64">
							<span class="flex min-w-0 items-center gap-3">
								<Monogram
									name={payment.workspace.name}
									seed={payment.workspace.id}
									class="size-8 shrink-0 rounded-lg text-[13px]"
								/>
								<a
									href={to.adminWorkspace(payment.workspace.id)}
									class="truncate font-medium hover:underline"
								>
									{payment.workspace.name}
								</a>
							</span>
						</Table.Cell>
					{/if}
					<Table.Cell>
						<a href={to.adminPayment(payment.id)} class="hover:underline">
							{KIND[payment.kind]()}
						</a>
						{#if payment.duplicate}
							<span class="text-gray-11">({m.admin_pay_duplicate()})</span>
						{/if}
					</Table.Cell>
					<Table.Cell class="text-right whitespace-nowrap tabular-nums">
						{minorMoney(payment.amount, payment.currency)}
					</Table.Cell>
					<Table.Cell><StatePill {tone}>{label()}</StatePill></Table.Cell>
					<Table.Cell class="hidden text-right text-gray-11 md:table-cell">
						<RelativeTime iso={payment.paid_at ?? payment.created_at} />
					</Table.Cell>
				</Table.Row>
			{/each}
		</Table.Body>
	</Table.Root>
</div>
