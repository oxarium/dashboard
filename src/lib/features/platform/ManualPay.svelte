<script lang="ts">
	import Card from '#lib/components/common/Card.svelte';
	import CopyButton from '#lib/components/common/CopyButton.svelte';
	import Field from '#lib/components/common/Field.svelte';
	import FormError from '#lib/components/common/FormError.svelte';
	import StatePill from '#lib/components/common/StatePill.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { FormController } from '#lib/components/common/form.svelte.js';
	import { dateTime, minorMoney } from '#lib/i18n/format.js';
	import { m } from '#lib/paraglide/messages.js';
	import { sendProof, type ManualTransfer, type PlatformCheckout } from './api.js';

	/**
	 * A payment by bank transfer, which an operator checks by hand: where to send it and exactly
	 * how much (the unique code tells this transfer from the others), then the proof. Two cards,
	 * the transfer and its proof, in the order they are done.
	 */
	let {
		workspaceId,
		checkout,
		manual,
		until
	}: {
		workspaceId: string;
		checkout: PlatformCheckout;
		manual: ManualTransfer;
		/** When what is not paid is dropped. */
		until?: string;
	} = $props();

	const MAX_BYTES = 5 * 1024 ** 2;
	const TYPES = ['image/jpeg', 'image/png', 'application/pdf'];

	let formEl = $state<HTMLFormElement | null>(null);
	const form = new FormController(() => formEl);
	let files = $state<FileList | null>(null);
	const file = $derived(files?.[0]);

	const amount = (minor: number) => minorMoney(minor, checkout.currency);
	// The number as a bank's form takes it: digits, with cents after a point.
	const plain = $derived(
		checkout.currency === 'USD'
			? (manual.transfer_amount / 100).toFixed(2)
			: String(manual.transfer_amount)
	);

	async function submit(event: SubmitEvent) {
		event.preventDefault();
		const problem = !file
			? m.field_required()
			: !TYPES.includes(file.type)
				? m.pay_proof_type()
				: file.size > MAX_BYTES
					? m.pay_proof_size()
					: undefined;
		if (!form.setFields(problem ? { file: problem } : {})) return;
		await form.run(async () => {
			await sendProof(workspaceId, file!);
			files = null;
		});
	}
</script>

<Card title={m.pay_transfer_title()}>
	<dl class="grid grid-cols-[8.5rem_1fr_auto] items-center gap-x-6 gap-y-2 text-sm">
		<dt class="text-gray-11">{m.workspace_pay_amount()}</dt>
		<dd class="col-span-2" data-testid="pay-amount">{amount(checkout.amount)}</dd>
		<dt class="text-gray-11">{m.pay_unique_code()}</dt>
		<dd class="col-span-2 tabular-nums" data-testid="pay-code">
			{amount(manual.unique_code)}
		</dd>
		<dt class="font-medium">{m.pay_transfer_exactly()}</dt>
		<dd class="text-xl font-semibold tracking-tight tabular-nums" data-testid="pay-transfer">
			{amount(manual.transfer_amount)}
		</dd>
		<dd><CopyButton value={plain} label={m.pay_copy_amount()} size="icon-sm" variant="ghost" /></dd>
	</dl>
	<dl
		class="mt-4 grid grid-cols-[8.5rem_1fr_auto] items-center gap-x-6 gap-y-2 border-t border-line pt-4 text-sm"
		data-testid="pay-account"
	>
		<dt class="text-gray-11">{m.pay_bank()}</dt>
		<dd class="col-span-2">{manual.bank}</dd>
		<dt class="text-gray-11">{m.pay_account_number()}</dt>
		<dd class="tabular-nums">{manual.account_number}</dd>
		<dd>
			<CopyButton
				value={manual.account_number.replace(/\s/g, '')}
				label={m.pay_copy_account()}
				size="icon-sm"
				variant="ghost"
			/>
		</dd>
		<dt class="text-gray-11">{m.pay_account_holder()}</dt>
		<dd class="col-span-2">{manual.account_holder}</dd>
		{#if until}
			<dt class="text-gray-11">{m.workspace_pay_until()}</dt>
			<dd class="col-span-2">{dateTime(until)}</dd>
		{/if}
	</dl>
</Card>

<Card title={m.pay_proof_title()}>
	{#snippet actions()}
		{#if manual.status === 'awaiting_review'}
			<StatePill tone="waiting">{m.pay_awaiting_review()}</StatePill>
		{:else if manual.status === 'rejected'}
			<StatePill tone="broken">{m.pay_rejected()}</StatePill>
		{/if}
	{/snippet}
	{#if manual.status === 'awaiting_review'}
		<p class="text-sm" data-testid="pay-proof-sent">
			{manual.proof_name}
			{#if manual.proof_at}
				<span class="text-gray-11">· {dateTime(manual.proof_at)}</span>
			{/if}
		</p>
	{:else}
		<form bind:this={formEl} class="grid gap-3" onsubmit={submit} novalidate>
			<FormError message={form.error} calm={form.calm} />
			<Field id="pay-proof" label={m.pay_proof_file()} error={form.fields.file}>
				{#snippet children(props)}
					<input
						{...props}
						name="file"
						type="file"
						accept={TYPES.join(',')}
						class="text-sm file:mr-3 file:h-8 file:cursor-pointer file:rounded-md file:border file:border-solid file:border-input file:bg-sheet file:px-3 file:text-sm file:font-medium"
						bind:files
						onchange={() => form.clear('file')}
					/>
				{/snippet}
			</Field>
			<div class="flex justify-end">
				<Button type="submit" disabled={form.pending}>
					{form.pending ? m.state_working() : m.pay_proof_send()}
				</Button>
			</div>
		</form>
	{/if}
</Card>
