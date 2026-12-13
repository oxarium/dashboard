<script lang="ts">
	import { describeError } from '#lib/api/errors.js';
	import { queryClient } from '#lib/api/query-client.js';
	import Field from '#lib/components/common/Field.svelte';
	import FormError from '#lib/components/common/FormError.svelte';
	import { FormController } from '#lib/components/common/form.svelte.js';
	import QueryError from '#lib/components/common/QueryError.svelte';
	import Switch from '#lib/components/common/Switch.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { Skeleton } from '#lib/components/ui/skeleton/index.js';
	import { Textarea } from '#lib/components/ui/textarea/index.js';
	import { useShell } from '#lib/features/shell/context.svelte.js';
	import { m } from '#lib/paraglide/messages.js';
	import { createQuery } from '@tanstack/svelte-query';
	import { toast } from 'svelte-sonner';
	import { billingKeys, billingSettingsQuery, updateBillingSettings } from './api';

	/** Who the seller is on a receipt, how payments are numbered, and test payments in production. */
	let { projectId }: { projectId: string } = $props();

	const shell = useShell();
	const admin = $derived(shell.can('admin'));
	const settings = createQuery(() => billingSettingsQuery(projectId));

	const TEXT = [
		'legal_name',
		'legal_address',
		'receipt_footer',
		'reference_prefix',
		'currency'
	] as const;
	type Draft = Record<(typeof TEXT)[number], string>;
	const blank: Draft = {
		legal_name: '',
		legal_address: '',
		receipt_footer: '',
		reference_prefix: '',
		currency: ''
	};
	let draft = $state<Draft>({ ...blank });
	let saved = $state<Draft>({ ...blank });
	// Receipts carry the prefix and the currency: both are fixed once the project has a payment.
	const locked = $derived(settings.data?.locked ?? false);
	let allowTest = $state(false);
	$effect(() => {
		const server = settings.data;
		if (!server) return;
		const next: Draft = {
			legal_name: server.legal_name ?? '',
			legal_address: server.legal_address ?? '',
			receipt_footer: server.receipt_footer ?? '',
			reference_prefix: server.reference_prefix,
			currency: server.currency
		};
		allowTest = server.allow_test_in_production;
		if (TEXT.every((key) => next[key] === saved[key])) return;
		for (const key of TEXT) if (draft[key] === saved[key]) draft[key] = next[key];
		saved = next;
	});
	const dirty = $derived(TEXT.some((key) => draft[key].trim() !== saved[key]));
	let formEl = $state<HTMLFormElement | null>(null);
	const form = new FormController(() => formEl);

	async function save(event: SubmitEvent) {
		event.preventDefault();
		const prefix = draft.reference_prefix.trim().toUpperCase();
		const currency = draft.currency.trim().toUpperCase();
		const errors: Record<string, string> = {};
		if (!/^[A-Z]{2,6}$/.test(prefix)) errors.reference_prefix = m.billing_settings_prefix_invalid();
		if (!/^[A-Z]{3}$/.test(currency)) errors.currency = m.billing_settings_currency_invalid();
		if (!form.setFields(errors)) return;
		await form.run(
			async () => {
				const next = await updateBillingSettings(projectId, {
					legal_name: draft.legal_name.trim() || null,
					legal_address: draft.legal_address.trim() || null,
					receipt_footer: draft.receipt_footer.trim() || null,
					// Both are fixed once there are payments: sent only when they changed.
					...(prefix === saved.reference_prefix ? {} : { reference_prefix: prefix }),
					...(currency === saved.currency ? {} : { currency })
				});
				queryClient.setQueryData(billingKeys.settings(projectId), next);
				void queryClient.invalidateQueries({ queryKey: billingKeys.all(projectId) });
				toast.success(m.billing_settings_saved());
			},
			{
				// Receipts already carry both once the project has payments.
				onError: (error) => {
					if (error.status !== 409) return false;
					form.setFields({
						...(prefix === saved.reference_prefix
							? {}
							: { reference_prefix: m.billing_settings_fixed() }),
						...(currency === saved.currency ? {} : { currency: m.billing_settings_fixed() })
					});
					return true;
				}
			}
		);
	}

	let switching = $state(false);
	async function setAllowTest(next: boolean) {
		switching = true;
		allowTest = next;
		try {
			const result = await updateBillingSettings(projectId, { allow_test_in_production: next });
			queryClient.setQueryData(billingKeys.settings(projectId), result);
		} catch (error) {
			allowTest = !next;
			toast.error(describeError(error));
		} finally {
			switching = false;
		}
	}
</script>

{#if settings.isPending}
	<div class="grid max-w-2xl gap-4" aria-busy="true">
		<Skeleton class="h-64 rounded-xl" />
	</div>
{:else if settings.isError}
	<QueryError error={settings.error} retry={() => settings.refetch()} />
{:else}
	<div class="grid max-w-2xl gap-5">
		<form bind:this={formEl} onsubmit={save} novalidate class="grid gap-5">
			<FormError message={form.error} />
			<section class="grid gap-4 card px-4 py-4" aria-labelledby="billing-receipts">
				<h2 id="billing-receipts" class="text-base font-semibold">
					{m.billing_settings_receipts()}
				</h2>
				<Field id="legal-name" label={m.billing_settings_legal_name()}>
					{#snippet children(props)}
						<Input
							{...props}
							bind:value={draft.legal_name}
							readonly={!admin}
							maxlength={120}
							autocomplete="off"
						/>
					{/snippet}
				</Field>
				<Field id="legal-address" label={m.billing_settings_legal_address()}>
					{#snippet children(props)}
						<Textarea
							{...props}
							bind:value={draft.legal_address}
							readonly={!admin}
							rows={2}
							maxlength={300}
						/>
					{/snippet}
				</Field>
				<Field id="receipt-footer" label={m.billing_settings_footer()}>
					{#snippet children(props)}
						<Input
							{...props}
							bind:value={draft.receipt_footer}
							readonly={!admin}
							maxlength={300}
							autocomplete="off"
						/>
					{/snippet}
				</Field>
			</section>

			<section class="grid gap-4 card px-4 py-4" aria-labelledby="billing-references">
				<h2 id="billing-references" class="text-base font-semibold">
					{m.billing_settings_reference()}
				</h2>
				<div class="grid gap-4 sm:grid-cols-2">
					<Field
						id="reference-prefix"
						label={m.billing_settings_prefix()}
						error={form.fields.reference_prefix}
						hint={locked ? m.billing_settings_fixed() : undefined}
					>
						{#snippet children(props)}
							<Input
								{...props}
								bind:value={draft.reference_prefix}
								readonly={!admin || locked}
								maxlength={6}
								autocomplete="off"
								autocapitalize="characters"
								spellcheck={false}
								class="font-mono text-[13px] uppercase"
								oninput={() => form.clear('reference_prefix')}
							/>
						{/snippet}
					</Field>
					<Field
						id="billing-currency"
						label={m.billing_settings_currency()}
						error={form.fields.currency}
						hint={locked ? m.billing_settings_fixed() : m.billing_settings_currency_only()}
					>
						{#snippet children(props)}
							<!-- The server takes IDR only for now: shown, not editable. -->
							<Input
								{...props}
								bind:value={draft.currency}
								readonly
								maxlength={3}
								autocomplete="off"
								autocapitalize="characters"
								spellcheck={false}
								class="font-mono text-[13px] uppercase"
								oninput={() => form.clear('currency')}
							/>
						{/snippet}
					</Field>
				</div>
			</section>
			{#if admin}
				<div>
					<Button type="submit" disabled={!dirty || form.pending}>
						{form.pending ? m.state_saving() : m.action_save()}
					</Button>
				</div>
			{/if}
		</form>

		<section class="flex items-center gap-3 card px-4 py-3.5">
			<div class="grid flex-1 gap-0.5">
				<span id="allow-test" class="text-sm font-medium">{m.billing_settings_test()}</span>
				<span id="allow-test-note" class="text-[13px] text-gray-11">
					{m.billing_settings_test_note()}
				</span>
			</div>
			<Switch
				checked={allowTest}
				labelledby="allow-test"
				describedby="allow-test-note"
				disabled={!admin || switching}
				onchange={setAllowTest}
			/>
		</section>
	</div>
{/if}
