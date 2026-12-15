<script lang="ts">
	import { page } from '$app/state';
	import Card from '#lib/components/common/Card.svelte';
	import ConfirmDialog from '#lib/components/common/ConfirmDialog.svelte';
	import PageHeader from '#lib/components/common/PageHeader.svelte';
	import QueryError from '#lib/components/common/QueryError.svelte';
	import RelativeTime from '#lib/components/common/RelativeTime.svelte';
	import RowsSkeleton from '#lib/components/common/RowsSkeleton.svelte';
	import StatePill from '#lib/components/common/StatePill.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import ReasonDialog from '#lib/features/admin/ReasonDialog.svelte';
	import {
		adminPaymentQuery,
		paymentProofPath,
		reviewPayment,
		type AdminPayment
	} from '#lib/features/admin/api.js';
	import ProofPanel from '#lib/features/billing/ProofPanel.svelte';
	import { planName } from '#lib/features/platform/text.js';
	import { amountText } from '#lib/features/admin/money.js';
	import { m } from '#lib/paraglide/messages.js';
	import { to } from '#lib/routes.js';
	import { createQuery } from '@tanstack/svelte-query';
	import { toast } from 'svelte-sonner';

	// One platform payment. A manual transfer waiting for review is approved once it is in the
	// bank account, or rejected with a reason; the Telegram message links here.
	const id = $derived(page.params.payment ?? '');
	const query = createQuery(() => adminPaymentQuery(id));
	const payment = $derived(query.data);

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

	let approving = $state(false);
	let rejecting = $state(false);

	// The Telegram message's Approve and Reject buttons link here with `?review=approve|reject`:
	// the matching dialog opens once, and still needs the operator's confirmation.
	let prefilled = false;
	$effect(() => {
		if (prefilled || !payment) return;
		prefilled = true;
		if (!payment.review) return;
		const asked = page.url.searchParams.get('review');
		if (asked === 'approve') approving = true;
		else if (asked === 'reject') rejecting = true;
	});
</script>

<PageHeader
	title={payment
		? m.admin_payment_title({ kind: KIND[payment.kind](), name: payment.workspace.name })
		: m.nav_payments()}
	back={{ href: to.adminApprovals(), label: m.admin_approvals() }}
>
	{#snippet badge()}
		{#if payment}
			{@const [tone, label] = payment.review
				? (['waiting', m.admin_pay_review] as const)
				: STATUS[payment.status]}
			<StatePill {tone}>{label()}</StatePill>
		{/if}
	{/snippet}
	{#snippet actions()}
		{#if payment?.review}
			<Button variant="destructive" onclick={() => (rejecting = true)}>{m.admin_reject()}</Button>
			<Button onclick={() => (approving = true)}>{m.admin_approve()}</Button>
		{/if}
	{/snippet}
</PageHeader>

{#if query.isPending}
	<RowsSkeleton rows={6} columns={3} />
{:else if query.isError}
	<QueryError error={query.error} retry={() => query.refetch()} />
{:else if payment}
	{@const amount = amountText(payment.amount, payment.currency)}
	<div class="grid max-w-3xl gap-4">
		<Card title={m.admin_payment_card()}>
			<dl class="grid grid-cols-[auto_1fr] gap-x-8 gap-y-2 text-sm">
				<dt class="text-gray-11">{m.field_workspace()}</dt>
				<dd>
					<a href={to.adminWorkspace(payment.workspace.id)} class="hover:underline">
						{payment.workspace.name}
					</a>
				</dd>
				{#if payment.plan}
					<dt class="text-gray-11">{m.admin_col_plan()}</dt>
					<dd>{planName(payment.plan)}</dd>
				{/if}
				<dt class="text-gray-11">{m.billing_col_amount()}</dt>
				<dd class="tabular-nums">{amount}</dd>
				{#if payment.transfer_amount !== null}
					<dt class="text-gray-11">{m.admin_col_transfer()}</dt>
					<dd class="font-medium tabular-nums">
						{amountText(payment.transfer_amount, payment.currency)}
					</dd>
				{/if}
				{#if payment.reference}
					<dt class="text-gray-11">{m.admin_col_reference()}</dt>
					<dd class="font-mono">{payment.reference}</dd>
				{/if}
				{#if payment.payer_email}
					<dt class="text-gray-11">{m.admin_col_payer()}</dt>
					<dd>{payment.payer_email}</dd>
				{/if}
				<dt class="text-gray-11">{m.field_created()}</dt>
				<dd><RelativeTime iso={payment.created_at} /></dd>
				{#if payment.paid_at}
					<dt class="text-gray-11">{m.admin_pay_paid()}</dt>
					<dd><RelativeTime iso={payment.paid_at} /></dd>
				{/if}
			</dl>
		</Card>

		<Card title={m.admin_proof_card()}>
			{#if payment.proof}
				<!-- The panel draws a rule above itself for billing's card; here it is the card's only content. -->
				<div class="[&>div]:border-t-0 [&>div]:pt-0">
					<ProofPanel
						source={paymentProofPath(payment.id)}
						reference={payment.reference ?? payment.id}
					/>
				</div>
			{:else}
				<p class="text-sm text-gray-11">{m.admin_no_proof()}</p>
			{/if}
		</Card>
	</div>

	<ConfirmDialog
		bind:open={approving}
		title={m.admin_approve_title({ amount, name: payment.workspace.name })}
		description={m.admin_approve_what()}
		tone="default"
		confirmLabel={m.admin_approve()}
		onConfirm={async () => {
			await reviewPayment(payment, 'approve');
			toast.success(m.admin_approved({ amount, name: payment.workspace.name }));
		}}
	/>
	<ReasonDialog
		bind:open={rejecting}
		title={m.admin_reject_title({ amount, name: payment.workspace.name })}
		description={m.admin_reject_what()}
		confirmLabel={m.admin_reject()}
		onConfirm={async (reason) => {
			await reviewPayment(payment, 'reject', reason);
			toast.success(m.admin_rejected({ amount, name: payment.workspace.name }));
		}}
	/>
{/if}
