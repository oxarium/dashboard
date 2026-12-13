<script lang="ts">
	import { queryClient } from '#lib/api/query-client.js';
	import Field from '#lib/components/common/Field.svelte';
	import FormError from '#lib/components/common/FormError.svelte';
	import { FormController } from '#lib/components/common/form.svelte.js';
	import QueryError from '#lib/components/common/QueryError.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import * as Sheet from '#lib/components/ui/sheet/index.js';
	import { Skeleton } from '#lib/components/ui/skeleton/index.js';
	import StatusBadge from '#lib/features/fleet/StatusBadge.svelte';
	import { useShell } from '#lib/features/shell/context.svelte.js';
	import { dateTime, money } from '#lib/i18n/format.js';
	import { m } from '#lib/paraglide/messages.js';
	import ExternalLinkIcon from '@lucide/svelte/icons/external-link';
	import ImageIcon from '@lucide/svelte/icons/image';
	import { createQuery } from '@tanstack/svelte-query';
	import { toast } from 'svelte-sonner';
	import { billingKeys, markRefunded, paymentQuery, type Payment } from './api';
	import ProofPanel from './ProofPanel.svelte';
	import {
		deliveryStatusView,
		EVENT_SOURCE,
		METHOD,
		parseAmount,
		paymentStatusView,
		PROVIDER
	} from './labels';

	/**
	 * One payment, start to finish: what the provider said, what the project's backend was told,
	 * and for an admin the two things done by hand: looking at the proof and recording a refund.
	 */
	let {
		open = $bindable(false),
		projectId,
		payment,
		onreview
	}: {
		open?: boolean;
		projectId: string;
		payment: Payment;
		onreview: (payment: Payment) => void;
	} = $props();

	const shell = useShell();
	const admin = $derived(shell.can('admin'));
	const detail = createQuery(() => ({
		...paymentQuery(projectId, payment.id),
		enabled: open
	}));
	// The row the sheet was opened from, until the full record arrives.
	const shown = $derived(detail.data ?? payment);
	const left = $derived(shown.amount - shown.refunded_amount);
	const refundable = $derived(
		admin && (shown.status === 'paid' || shown.status === 'partially_refunded') && left > 0
	);
	/** Links come from the API: they are followed only when they are plain https. */
	const safe = (url: string | null | undefined) => (url?.startsWith('https://') ? url : undefined);

	let proofOpen = $state(false);
	$effect(() => {
		// A closed sheet, or another payment, starts with the proof hidden again.
		void payment.id;
		if (!open) proofOpen = false;
	});

	let refunding = $state(false);
	let amount = $state('');
	let reason = $state('');
	let formEl = $state<HTMLFormElement | null>(null);
	const form = new FormController(() => formEl);
	// One key per distinct refund: a retry of the same one (a lost answer) cannot count twice.
	let attempt = { fingerprint: '', key: '' };
	$effect(() => {
		if (open) return;
		refunding = false;
		amount = reason = '';
	});
	async function refund(event: SubmitEvent) {
		event.preventDefault();
		const value = parseAmount(amount);
		const errors: Record<string, string> = {};
		if (value === null || value < 1 || value > left)
			errors.amount = m.billing_refund_amount_invalid({ max: money(left, shown.currency) });
		if (!reason.trim()) errors.reason = m.field_required();
		if (!form.setFields(errors) || value === null) return;
		const fingerprint = JSON.stringify([payment.id, value, reason.trim()]);
		if (attempt.fingerprint !== fingerprint) attempt = { fingerprint, key: crypto.randomUUID() };
		await form.run(async () => {
			await markRefunded(projectId, payment.id, attempt.key, value, reason.trim());
			attempt = { fingerprint: '', key: '' };
			await queryClient.invalidateQueries({ queryKey: billingKeys.all(projectId) });
			toast.success(m.billing_refund_recorded({ reference: payment.reference }));
			refunding = false;
			amount = reason = '';
		});
	}
</script>

<Sheet.Root bind:open>
	<Sheet.Content side="right" class="w-full gap-0 overflow-y-auto sm:max-w-md">
		<Sheet.Header class="border-b px-5 py-4">
			<Sheet.Title class="font-mono text-base">{payment.reference}</Sheet.Title>
			<Sheet.Description>{shown.product_name}</Sheet.Description>
		</Sheet.Header>

		<div class="grid gap-5 px-5 py-4">
			<div class="flex flex-wrap items-end gap-x-3 gap-y-1">
				<p class="text-2xl font-semibold tracking-tight tabular-nums">
					{money(shown.amount, shown.currency)}
				</p>
				<StatusBadge class="mb-1" view={paymentStatusView(shown.status)} />
				{#if shown.mode === 'test'}
					<span
						class="mb-1 rounded-md bg-warning-subtle px-1.5 py-0.5 text-[11px] font-medium text-warning-text ring-1 ring-warning-line"
					>
						{m.billing_mode_test()}
					</span>
				{/if}
			</div>

			<dl class="grid grid-cols-[auto_minmax(0,1fr)] gap-x-5 gap-y-1.5 text-[13px]">
				<dt class="text-gray-11">{m.billing_col_customer()}</dt>
				<dd class="truncate">{shown.customer_email ?? m.billing_guest()}</dd>
				<dt class="text-gray-11">{m.billing_col_method()}</dt>
				<dd>
					{shown.method ? METHOD[shown.method]() : m.billing_method_none()}
					{#if shown.provider && shown.provider !== 'manual'}
						<span class="text-gray-11">· {PROVIDER[shown.provider]()}</span>
					{/if}
				</dd>
				{#if shown.unique_code}
					<dt class="text-gray-11">{m.billing_unique_code()}</dt>
					<dd class="font-mono tabular-nums">{shown.unique_code}</dd>
				{/if}
				{#if shown.refunded_amount > 0}
					<dt class="text-gray-11">{m.billing_status_refunded()}</dt>
					<dd class="tabular-nums">{money(shown.refunded_amount, shown.currency)}</dd>
				{/if}
				<dt class="text-gray-11">{m.field_created()}</dt>
				<dd>{dateTime(shown.created_at)}</dd>
				{#if shown.paid_at}
					<dt class="text-gray-11">{m.billing_status_paid()}</dt>
					<dd>{dateTime(shown.paid_at)}</dd>
				{:else if shown.status === 'pending'}
					<dt class="text-gray-11">{m.billing_expires()}</dt>
					<dd>{dateTime(shown.expires_at)}</dd>
				{/if}
				{#if shown.receipt_number}
					<dt class="text-gray-11">{m.billing_receipt()}</dt>
					<dd class="font-mono">{shown.receipt_number}</dd>
				{/if}
			</dl>

			<div class="flex flex-wrap gap-2">
				{#if admin && shown.status === 'awaiting_review'}
					<Button size="sm" onclick={() => onreview(payment)}>{m.billing_review_open()}</Button>
				{/if}
				{#if admin && shown.has_proof}
					<Button
						variant="outline"
						size="sm"
						aria-expanded={proofOpen}
						aria-controls="payment-proof"
						onclick={() => (proofOpen = !proofOpen)}
					>
						<ImageIcon aria-hidden="true" />
						{proofOpen ? m.billing_proof_hide() : m.billing_proof_view()}
					</Button>
				{/if}
				{#if safe(detail.data?.receipt_url)}
					<Button
						variant="outline"
						size="sm"
						href={safe(detail.data?.receipt_url)}
						target="_blank"
						rel="noreferrer"
					>
						<ExternalLinkIcon aria-hidden="true" />
						{m.billing_receipt()}
					</Button>
				{/if}
				{#if refundable && !refunding}
					<Button variant="outline" size="sm" onclick={() => (refunding = true)}>
						{m.billing_refund_record()}
					</Button>
				{/if}
			</div>

			{#if admin && shown.has_proof && proofOpen}
				{#key payment.id}
					<ProofPanel
						id="payment-proof"
						{projectId}
						paymentId={payment.id}
						reference={shown.reference}
					/>
				{/key}
			{/if}

			{#if refunding}
				<form
					bind:this={formEl}
					onsubmit={refund}
					novalidate
					class="grid gap-3 rounded-xl well px-4 py-3.5"
				>
					<p class="text-[13px] text-gray-11">{m.billing_refund_note()}</p>
					<FormError message={form.error} />
					<Field id="refund-amount" label={m.billing_col_amount()} error={form.fields.amount}>
						{#snippet children(props)}
							<Input
								{...props}
								bind:value={amount}
								inputmode="numeric"
								maxlength={15}
								autocomplete="off"
								placeholder={String(left)}
								class="tabular-nums"
								oninput={() => form.clear('amount')}
							/>
						{/snippet}
					</Field>
					<Field id="refund-reason" label={m.billing_refund_reason()} error={form.fields.reason}>
						{#snippet children(props)}
							<Input
								{...props}
								bind:value={reason}
								maxlength={200}
								autocomplete="off"
								oninput={() => form.clear('reason')}
							/>
						{/snippet}
					</Field>
					<div class="flex gap-2">
						<Button type="submit" size="sm" disabled={form.pending}>
							{form.pending ? m.state_working() : m.billing_refund_record()}
						</Button>
						<Button type="button" variant="ghost" size="sm" onclick={() => (refunding = false)}>
							{m.action_cancel()}
						</Button>
					</div>
				</form>
			{/if}

			{#if detail.isPending}
				<Skeleton class="h-28 rounded-xl" />
			{:else if detail.isError}
				<QueryError error={detail.error} retry={() => detail.refetch()} />
			{:else}
				{#if detail.data.review}
					{@const review = detail.data.review}
					<section aria-labelledby="payment-review" class="grid gap-1 text-[13px]">
						<h3 id="payment-review" class="text-sm font-semibold">{m.billing_review_heading()}</h3>
						<p>
							{review.decision === 'approve'
								? m.billing_review_by_approved({ name: review.by })
								: m.billing_review_by_rejected({ name: review.by })}
							<span class="text-gray-11">· {dateTime(review.at)}</span>
						</p>
						{#if review.note}<p class="text-gray-11">{review.note}</p>{/if}
					</section>
				{/if}

				<section aria-labelledby="payment-events" class="grid gap-2">
					<h3 id="payment-events" class="text-sm font-semibold">{m.billing_events()}</h3>
					<ol class="grid gap-2 border-l border-line pl-4" aria-labelledby="payment-events">
						{#each detail.data.events as event, index (index)}
							<li class="relative grid gap-0.5 text-[13px]">
								<span
									class="absolute top-1.5 -left-[19.5px] size-1.5 rounded-full bg-gray-8"
									aria-hidden="true"
								></span>
								<span class="flex flex-wrap items-center gap-x-2">
									<span class="font-medium">{paymentStatusView(event.status).label}</span>
									<span class="text-gray-11">{EVENT_SOURCE[event.source]()}</span>
								</span>
								<span class="text-gray-11">{dateTime(event.at)}</span>
								{#if event.detail}<span class="text-gray-11">{event.detail}</span>{/if}
							</li>
						{/each}
					</ol>
				</section>

				<section aria-labelledby="payment-deliveries" class="grid gap-2">
					<h3 id="payment-deliveries" class="text-sm font-semibold">
						{m.billing_told_backend()}
					</h3>
					{#if detail.data.deliveries.length === 0}
						<p class="text-[13px] text-gray-11">{m.billing_deliveries_empty()}</p>
					{:else}
						<ul class="grid gap-1.5" aria-labelledby="payment-deliveries">
							{#each detail.data.deliveries as delivery (delivery.id)}
								<li class="flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px]">
									<span class="font-mono">{delivery.event}</span>
									<StatusBadge view={deliveryStatusView(delivery.status)} />
									<span class="ml-auto text-gray-11">{dateTime(delivery.created_at)}</span>
								</li>
							{/each}
						</ul>
					{/if}
				</section>
			{/if}
		</div>
	</Sheet.Content>
</Sheet.Root>
