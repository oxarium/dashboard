<script lang="ts">
	import { queryClient } from '#lib/api/query-client.js';
	import Field from '#lib/components/common/Field.svelte';
	import FormError from '#lib/components/common/FormError.svelte';
	import { FormController } from '#lib/components/common/form.svelte.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { Label } from '#lib/components/ui/label/index.js';
	import * as Select from '#lib/components/ui/select/index.js';
	import { money } from '#lib/i18n/format.js';
	import { m } from '#lib/paraglide/messages.js';
	import { toast } from 'svelte-sonner';
	import { billingKeys, createProduct, PRODUCT_KINDS, type ProductKind } from './api';
	import { KIND, MIN_AMOUNT, parseAmount } from './labels';

	let {
		open = $bindable(false),
		projectId,
		currency
	}: { open?: boolean; projectId: string; currency: string } = $props();

	let name = $state('');
	let kind = $state<ProductKind>('one_time');
	let amount = $state('');
	let interval = $state<'month' | 'year'>('month');
	let entitlement = $state('');
	let formEl = $state<HTMLFormElement | null>(null);
	const form = new FormController(() => formEl);

	$effect(() => {
		if (open) return;
		name = '';
		kind = 'one_time';
		amount = '';
		interval = 'month';
		entitlement = '';
	});

	const INTERVAL = { month: m.billing_interval_month, year: m.billing_interval_year };

	async function submit(event: SubmitEvent) {
		event.preventDefault();
		const title = name.trim();
		const value = parseAmount(amount);
		const errors: Record<string, string> = {};
		if (!title) errors.name = m.field_required();
		if (!amount.trim()) errors.amount = m.field_required();
		else if (value === null || value < MIN_AMOUNT)
			errors.amount = m.billing_product_amount_invalid({ min: money(MIN_AMOUNT, currency) });
		if (!form.setFields(errors) || value === null) return;
		await form.run(
			async () => {
				const created = await createProduct(projectId, {
					name: title,
					kind,
					amount: value,
					interval: kind === 'subscription' ? interval : null,
					entitlement: entitlement.trim() || null
				});
				void queryClient.invalidateQueries({ queryKey: billingKeys.products(projectId) });
				toast.success(m.billing_product_added({ name: created.name }));
				open = false;
			},
			{
				onError: (error) => {
					if (error.code !== 'name_taken') return false;
					form.setFields({ name: m.billing_product_name_taken() });
					return true;
				}
			}
		);
	}
</script>

<Dialog.Root bind:open>
	<Dialog.Content class="sm:max-w-md">
		<form bind:this={formEl} onsubmit={submit} novalidate class="grid gap-5">
			<Dialog.Header>
				<Dialog.Title>{m.billing_product_add()}</Dialog.Title>
			</Dialog.Header>
			<FormError message={form.error} />
			<Field id="product-name" label={m.field_name()} error={form.fields.name}>
				{#snippet children(props)}
					<Input
						{...props}
						bind:value={name}
						maxlength={64}
						autocomplete="off"
						oninput={() => form.clear('name')}
					/>
				{/snippet}
			</Field>
			<div class="grid gap-4 sm:grid-cols-2">
				<div class="grid content-start gap-1.5">
					<Label id="product-kind-label">{m.field_type()}</Label>
					<Select.Root
						type="single"
						value={kind}
						onValueChange={(value) => (kind = value as ProductKind)}
					>
						<Select.Trigger class="w-full" aria-labelledby="product-kind-label">
							{KIND[kind]()}
						</Select.Trigger>
						<Select.Content>
							{#each PRODUCT_KINDS as option (option)}
								<Select.Item value={option} label={KIND[option]()}>{KIND[option]()}</Select.Item>
							{/each}
						</Select.Content>
					</Select.Root>
				</div>
				{#if kind === 'subscription'}
					<div class="grid content-start gap-1.5">
						<Label id="product-interval-label">{m.billing_product_interval()}</Label>
						<Select.Root
							type="single"
							value={interval}
							onValueChange={(value) => (interval = value as 'month' | 'year')}
						>
							<Select.Trigger class="w-full" aria-labelledby="product-interval-label">
								{INTERVAL[interval]()}
							</Select.Trigger>
							<Select.Content>
								{#each ['month', 'year'] as const as option (option)}
									<Select.Item value={option} label={INTERVAL[option]()}>
										{INTERVAL[option]()}
									</Select.Item>
								{/each}
							</Select.Content>
						</Select.Root>
					</div>
				{/if}
			</div>
			<Field
				id="product-amount"
				label="{m.billing_product_price()} ({currency})"
				error={form.fields.amount}
			>
				{#snippet children(props)}
					<Input
						{...props}
						bind:value={amount}
						inputmode="numeric"
						autocomplete="off"
						placeholder="99.000"
						maxlength={16}
						class="tabular-nums"
						oninput={() => form.clear('amount')}
					/>
				{/snippet}
			</Field>
			<Field id="product-entitlement" label={m.billing_product_entitlement()}>
				{#snippet children(props)}
					<Input
						{...props}
						bind:value={entitlement}
						placeholder="pro"
						maxlength={40}
						autocomplete="off"
						autocapitalize="none"
						spellcheck={false}
						class="font-mono text-[13px]"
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
					{form.pending ? m.state_working() : m.billing_product_add()}
				</Button>
			</Dialog.Footer>
		</form>
	</Dialog.Content>
</Dialog.Root>
