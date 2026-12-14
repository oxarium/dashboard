<script lang="ts">
	import { queryClient } from '#lib/api/query-client.js';
	import FormError from '#lib/components/common/FormError.svelte';
	import { FormController } from '#lib/components/common/form.svelte.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import { Label } from '#lib/components/ui/label/index.js';
	import { Textarea } from '#lib/components/ui/textarea/index.js';
	import { dateTime, money } from '#lib/i18n/format.js';
	import { m } from '#lib/paraglide/messages.js';
	import FileCheckIcon from '@lucide/svelte/icons/file-check';
	import FileXIcon from '@lucide/svelte/icons/file-x';
	import { toast } from 'svelte-sonner';
	import { billingKeys, reviewPayment, type Payment } from './api';
	import ProofPanel from './ProofPanel.svelte';

	/** A bank transfer the customer says they made: an admin checks the bank and decides. */
	let {
		open = $bindable(false),
		projectId,
		payment
	}: { open?: boolean; projectId: string; payment: Payment } = $props();

	let note = $state('');
	let deciding = $state<'approve' | 'reject'>();
	const form = new FormController();
	let proofOpen = $state(false);
	$effect(() => {
		if (!open) {
			note = '';
			proofOpen = false;
		}
	});

	async function decide(decision: 'approve' | 'reject') {
		deciding = decision;
		await form.run(async () => {
			await reviewPayment(projectId, payment.id, decision, note);
			void queryClient.invalidateQueries({ queryKey: billingKeys.all(projectId) });
			toast.success(
				decision === 'approve'
					? m.billing_review_approved({ reference: payment.reference })
					: m.billing_review_rejected({ reference: payment.reference })
			);
			open = false;
		});
		deciding = undefined;
	}
</script>

<Dialog.Root bind:open>
	<Dialog.Content class="sm:max-w-md">
		<Dialog.Header>
			<Dialog.Title class="wrap-anywhere">
				{m.billing_review_title({ reference: payment.reference })}
			</Dialog.Title>
		</Dialog.Header>
		<div class="border-y border-line py-3">
			<!-- What arrives at the bank is the price plus the unique code: the figure to match. -->
			<p class="text-2xl font-semibold tracking-tight tabular-nums">
				{money(payment.amount + (payment.unique_code ?? 0), payment.currency)}
			</p>
			{#if payment.unique_code}
				<p class="text-[13px] text-gray-11 tabular-nums">
					{m.billing_review_transferred({
						amount: money(payment.amount, payment.currency),
						code: String(payment.unique_code)
					})}
				</p>
			{/if}
			<dl class="mt-2 grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1 text-[13px]">
				<dt class="text-gray-11">{m.billing_col_customer()}</dt>
				<dd class="truncate">{payment.customer_email ?? m.billing_guest()}</dd>
				<dt class="text-gray-11">{m.billing_col_product()}</dt>
				<dd class="truncate">{payment.product_name}</dd>
				<dt class="text-gray-11">{m.field_created()}</dt>
				<dd>{dateTime(payment.created_at)}</dd>
				<dt class="text-gray-11">{m.billing_review_proof()}</dt>
				<dd class="flex items-center gap-1.5">
					{#if payment.has_proof}
						<FileCheckIcon class="size-4 text-success-text" aria-hidden="true" />
						{m.billing_review_proof_yes()}
						<Button
							variant="link"
							size="sm"
							class="h-auto p-0"
							aria-expanded={proofOpen}
							aria-controls="review-proof"
							onclick={() => (proofOpen = !proofOpen)}
						>
							{proofOpen ? m.billing_proof_hide() : m.billing_proof_view()}
						</Button>
					{:else}
						<FileXIcon class="size-4 text-warning-text" aria-hidden="true" />
						{m.billing_review_proof_no()}
					{/if}
				</dd>
			</dl>
		</div>
		{#if open && payment.has_proof && proofOpen}
			<ProofPanel
				id="review-proof"
				{projectId}
				paymentId={payment.id}
				reference={payment.reference}
			/>
		{/if}
		<div class="grid gap-1.5">
			<Label for="review-note">{m.billing_review_note()}</Label>
			<Textarea id="review-note" bind:value={note} rows={2} maxlength={500} />
		</div>
		<FormError message={form.error} calm={form.calm} />
		<Dialog.Footer>
			<Button
				variant="outline"
				class="text-danger-text sm:mr-auto"
				disabled={form.pending}
				onclick={() => decide('reject')}
			>
				{deciding === 'reject' ? m.state_working() : m.billing_review_reject()}
			</Button>
			<Dialog.Close>
				{#snippet child({ props })}
					<Button {...props} variant="outline">{m.action_cancel()}</Button>
				{/snippet}
			</Dialog.Close>
			<Button disabled={form.pending} onclick={() => decide('approve')}>
				{deciding === 'approve' ? m.state_working() : m.billing_review_approve()}
			</Button>
		</Dialog.Footer>
	</Dialog.Content>
</Dialog.Root>
