<script lang="ts">
	import { queryClient } from '#lib/api/query-client.js';
	import Field from '#lib/components/common/Field.svelte';
	import FormError from '#lib/components/common/FormError.svelte';
	import { FormController } from '#lib/components/common/form.svelte.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { m } from '#lib/paraglide/messages.js';
	import { toast } from 'svelte-sonner';
	import { adjustBalance, ledgerKeys, type Ledger } from './api';
	import Choice from './Choice.svelte';
	import { ledgerAmount, parseLedgerAmount } from './units';

	/**
	 * Adds to or takes from one person's balance by hand. The entry stays forever with the reason
	 * and the admin's name, so the reason is asked, and the balance it leads to is shown first.
	 */
	let {
		open = $bindable(false),
		workspaceId,
		ledger,
		account
	}: {
		open?: boolean;
		workspaceId: string;
		ledger: Ledger;
		account: { user_id: string; email: string; balance: number };
	} = $props();

	let direction = $state<'credit' | 'debit'>('credit');
	let amount = $state('');
	let reason = $state('');
	let formEl = $state<HTMLFormElement | null>(null);
	const form = new FormController(() => formEl);
	// One key per distinct adjustment: a retry of the same one cannot apply twice.
	let attempt = { fingerprint: '', key: '' };

	$effect(() => {
		if (!open) return;
		direction = 'credit';
		amount = '';
		reason = '';
		form.error = undefined;
		form.fields = {};
	});

	const floor = $derived(ledger.allow_negative ? ledger.min_balance : 0);
	const parsed = $derived(parseLedgerAmount(amount, ledger.scale));
	const after = $derived(
		parsed ? account.balance + (direction === 'credit' ? parsed : -parsed) : null
	);

	async function submit(event: SubmitEvent) {
		event.preventDefault();
		const why = reason.trim();
		const errors: Record<string, string> = {};
		if (!parsed) errors.amount = m.ledger_amount_invalid();
		else if (direction === 'debit' && account.balance - parsed < floor)
			errors.amount = m.ledger_insufficient({ amount: ledgerAmount(floor, ledger) });
		if (!why) errors.reason = m.field_required();
		if (!form.setFields(errors) || !parsed) return;
		const fingerprint = JSON.stringify([account.user_id, direction, parsed, why]);
		if (attempt.fingerprint !== fingerprint) attempt = { fingerprint, key: crypto.randomUUID() };
		await form.run(
			async () => {
				const entry = await adjustBalance(workspaceId, ledger.name, attempt.key, {
					user_id: account.user_id,
					direction,
					amount: parsed,
					reason: why
				});
				attempt = { fingerprint: '', key: '' };
				await queryClient.invalidateQueries({ queryKey: ledgerKeys.all(workspaceId) });
				if ('balance_after' in entry)
					toast.success(
						m.ledger_adjusted({
							email: account.email,
							amount: ledgerAmount(entry.balance_after, ledger)
						})
					);
				open = false;
			},
			{
				onError: (error) => {
					if (error.problem !== 'insufficient_balance') return false;
					form.setFields({
						amount: m.ledger_insufficient({ amount: ledgerAmount(floor, ledger) })
					});
					void queryClient.invalidateQueries({ queryKey: ledgerKeys.all(workspaceId) });
					return true;
				}
			}
		);
	}
</script>

<Dialog.Root bind:open>
	<Dialog.Content class="sm:max-w-sm">
		<form bind:this={formEl} onsubmit={submit} novalidate class="grid gap-5">
			<Dialog.Header>
				<Dialog.Title class="wrap-anywhere">
					{m.ledger_adjust_title({ email: account.email })}
				</Dialog.Title>
				<Dialog.Description class="tabular-nums">
					{m.ledger_balance()}: {ledgerAmount(account.balance, ledger)}
				</Dialog.Description>
			</Dialog.Header>
			<FormError message={form.error} />
			<Choice
				bind:value={direction}
				name="adjust-direction"
				legend={m.ledger_direction()}
				hideLegend
				options={[
					{ value: 'credit', label: m.ledger_add() },
					{ value: 'debit', label: m.ledger_deduct() }
				]}
			/>
			<div class="grid gap-1.5">
				<Field
					id="adjust-amount"
					label={m.ledger_amount({ unit: ledger.unit })}
					error={form.fields.amount}
				>
					{#snippet children(props)}
						<Input
							{...props}
							bind:value={amount}
							inputmode={ledger.scale > 0 ? 'decimal' : 'numeric'}
							maxlength={16}
							autocomplete="off"
							class="tabular-nums"
							oninput={() => form.clear('amount')}
						/>
					{/snippet}
				</Field>
				{#if after !== null && !form.fields.amount}
					<p class="text-[13px] text-gray-11 tabular-nums" aria-live="polite">
						{m.ledger_new_balance({ amount: ledgerAmount(after, ledger) })}
					</p>
				{/if}
			</div>
			<Field id="adjust-reason" label={m.ledger_reason()} error={form.fields.reason}>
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
			<Dialog.Footer>
				<Dialog.Close>
					{#snippet child({ props })}
						<Button {...props} type="button" variant="outline">{m.action_cancel()}</Button>
					{/snippet}
				</Dialog.Close>
				<Button type="submit" disabled={form.pending}>
					{form.pending
						? m.state_working()
						: direction === 'credit'
							? m.ledger_add()
							: m.ledger_deduct()}
				</Button>
			</Dialog.Footer>
		</form>
	</Dialog.Content>
</Dialog.Root>
