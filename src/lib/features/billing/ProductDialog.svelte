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
	import { useShell } from '#lib/features/shell/context.svelte.js';
	import { m } from '#lib/paraglide/messages.js';
	import { toast } from 'svelte-sonner';
	import {
		BILLING_NAME,
		billingKeys,
		createProduct,
		PRODUCT_KINDS,
		updateProduct,
		type Product,
		type ProductKind
	} from './api';
	import { KIND, parseAmount } from './labels';

	/**
	 * A new product, or with `editing` a change to one. Its key and type stay as they were made:
	 * the project's code names the key, and payments point at the product.
	 */
	let {
		open = $bindable(false),
		projectId,
		currency,
		editing
	}: {
		open?: boolean;
		projectId: string;
		currency: string;
		editing?: Product | undefined;
	} = $props();

	let name = $state('');
	let key = $state('');
	let keyTouched = $state(false);
	let description = $state('');
	let kind = $state<ProductKind>('one_time');
	let amount = $state('');
	let interval = $state<'month' | 'year'>('month');
	let entitlement = $state('');
	let accessDays = $state('');
	let graceDays = $state('0');
	let ledger = $state('');
	let credit = $state('');
	let formEl = $state<HTMLFormElement | null>(null);
	const form = new FormController(() => formEl);
	// A top-up whose customer chooses the amount is made by the API or CLI; here it keeps its range.
	const ranged = $derived(editing?.kind === 'top_up' && editing.amount === null);
	// A top-up credits a ledger: offered only where balances are on (or when one is being edited).
	const shell = useShell();
	const kinds = $derived(
		PRODUCT_KINDS.filter((option) => option !== 'top_up' || shell.has('ledger') || editing)
	);

	$effect(() => {
		if (!open) return;
		name = editing?.name ?? '';
		key = editing?.key ?? '';
		keyTouched = Boolean(editing);
		description = editing?.description ?? '';
		kind = editing?.kind ?? 'one_time';
		amount = editing?.amount ? String(editing.amount) : '';
		interval = editing?.interval ?? 'month';
		entitlement = editing?.entitlement ?? '';
		accessDays = editing?.access_days ? String(editing.access_days) : '';
		graceDays = String(editing?.grace_days ?? 0);
		ledger = editing?.top_up?.ledger ?? '';
		credit = editing?.top_up?.credit ? String(editing.top_up.credit) : '';
		form.error = undefined;
		form.fields = {};
	});

	/** "Pro monthly" → `pro_monthly`, until someone types a key of their own. */
	function suggestKey() {
		if (keyTouched) return;
		key = name
			.toLowerCase()
			.replace(/[^a-z0-9]+/g, '_')
			.replace(/^[^a-z]+|_+$/g, '')
			.slice(0, 40);
	}

	const INTERVAL = { month: m.billing_interval_month, year: m.billing_interval_year };
	const whole = (text: string) => (/^\d{1,9}$/.test(text.trim()) ? Number(text.trim()) : null);

	async function submit(event: SubmitEvent) {
		event.preventDefault();
		const title = name.trim();
		const price = parseAmount(amount);
		const days = accessDays.trim() ? whole(accessDays) : null;
		const grace = whole(graceDays);
		const units = whole(credit);
		const grants = entitlement.trim();
		const errors: Record<string, string> = {};
		if (!title) errors.name = m.field_required();
		if (!BILLING_NAME.test(key)) errors.key = m.billing_product_key_invalid();
		if (!ranged) {
			if (!amount.trim()) errors.amount = m.field_required();
			else if (price === null || price < 1)
				errors.amount = m.billing_product_amount_invalid({ min: 1 });
		}
		if (kind !== 'top_up' && grants && !BILLING_NAME.test(grants))
			errors.entitlement = m.billing_product_key_invalid();
		if (kind === 'one_time' && accessDays.trim() && (days === null || days < 1))
			errors.access_days = m.billing_product_days_invalid();
		else if (kind === 'one_time' && days !== null && days > 36_500)
			errors.access_days = m.billing_product_days_max();
		if (kind === 'subscription' && (grace === null || grace > 7))
			errors.grace_days = m.billing_product_grace_invalid();
		if (kind === 'top_up') {
			if (!ledger.trim()) errors['top_up.ledger'] = m.field_required();
			if (!ranged && (units === null || units < 1))
				errors['top_up.credit'] = m.billing_product_credit_invalid();
		}
		if (!form.setFields(errors)) return;

		const shared = {
			name: title,
			description: description.trim() || null,
			...(ranged || price === null ? {} : { amount: price }),
			...(kind === 'subscription' ? { interval, grace_days: grace ?? 0 } : {}),
			...(kind === 'one_time' ? { access_days: days } : {}),
			...(kind === 'top_up' ? {} : { entitlement: grants || null })
		};
		await form.run(
			async () => {
				if (editing) {
					await updateProduct(editing.id, {
						...shared,
						...(kind === 'top_up' && !ranged && units ? { top_up: { credit: units } } : {})
					});
				} else {
					await createProduct(projectId, {
						...shared,
						key,
						kind,
						grace_days: kind === 'subscription' ? (grace ?? 0) : 0,
						...(kind === 'top_up' && units
							? { top_up: { ledger: ledger.trim(), credit: units } }
							: {})
					});
				}
				void queryClient.invalidateQueries({ queryKey: billingKeys.products(projectId) });
				toast.success(
					editing
						? m.billing_product_saved({ name: title })
						: m.billing_product_added({ name: title })
				);
				open = false;
			},
			{
				onError: (error) => {
					if (error.code !== 'name_taken') return false;
					form.setFields({ key: m.billing_product_key_taken() });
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
				<Dialog.Title>{editing ? m.billing_product_edit() : m.billing_product_add()}</Dialog.Title>
			</Dialog.Header>
			<FormError message={form.error} calm={form.calm} />
			<div class="grid gap-4 sm:grid-cols-2">
				<Field id="product-name" label={m.field_name()} error={form.fields.name}>
					{#snippet children(props)}
						<Input
							{...props}
							bind:value={name}
							maxlength={80}
							autocomplete="off"
							oninput={() => {
								form.clear('name');
								suggestKey();
							}}
						/>
					{/snippet}
				</Field>
				<Field id="product-key" label={m.billing_product_key()} error={form.fields.key}>
					{#snippet children(props)}
						<Input
							{...props}
							bind:value={key}
							placeholder="pro_monthly"
							disabled={Boolean(editing)}
							maxlength={40}
							autocomplete="off"
							autocapitalize="none"
							spellcheck={false}
							class="font-mono text-[13px]"
							oninput={() => {
								keyTouched = true;
								form.clear('key');
							}}
						/>
					{/snippet}
				</Field>
			</div>
			<div class="grid gap-4 sm:grid-cols-2">
				<div class="grid content-start gap-1.5">
					<Label id="product-kind-label">{m.field_type()}</Label>
					<Select.Root
						type="single"
						value={kind}
						disabled={Boolean(editing)}
						onValueChange={(value) => (kind = value as ProductKind)}
					>
						<Select.Trigger class="w-full" aria-labelledby="product-kind-label">
							{KIND[kind]()}
						</Select.Trigger>
						<Select.Content>
							{#each kinds as option (option)}
								<Select.Item value={option} label={KIND[option]()}>{KIND[option]()}</Select.Item>
							{/each}
						</Select.Content>
					</Select.Root>
				</div>
				{#if !ranged}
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
				{/if}
			</div>
			{#if editing && !ranged}
				<p class="-mt-2 text-[13px] text-gray-11">{m.billing_product_price_note()}</p>
			{/if}

			{#if kind === 'subscription'}
				<div class="grid gap-4 sm:grid-cols-2">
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
					<Field
						id="product-grace"
						label={m.billing_product_grace_days()}
						error={form.fields.grace_days}
					>
						{#snippet children(props)}
							<Input
								{...props}
								bind:value={graceDays}
								inputmode="numeric"
								maxlength={1}
								autocomplete="off"
								class="tabular-nums"
								oninput={() => form.clear('grace_days')}
							/>
						{/snippet}
					</Field>
				</div>
			{/if}

			{#if kind === 'top_up'}
				<div class="grid gap-4 sm:grid-cols-2">
					<Field
						id="product-ledger"
						label={m.billing_product_ledger()}
						error={form.fields['top_up.ledger']}
					>
						{#snippet children(props)}
							<Input
								{...props}
								bind:value={ledger}
								placeholder="credits"
								disabled={Boolean(editing)}
								maxlength={30}
								autocomplete="off"
								autocapitalize="none"
								spellcheck={false}
								class="font-mono text-[13px]"
								oninput={() => form.clear('top_up.ledger')}
							/>
						{/snippet}
					</Field>
					{#if !ranged}
						<Field
							id="product-credit"
							label={m.billing_product_credit()}
							error={form.fields['top_up.credit']}
						>
							{#snippet children(props)}
								<Input
									{...props}
									bind:value={credit}
									inputmode="numeric"
									maxlength={9}
									autocomplete="off"
									class="tabular-nums"
									oninput={() => form.clear('top_up.credit')}
								/>
							{/snippet}
						</Field>
					{/if}
				</div>
			{:else}
				<div class="grid gap-4 sm:grid-cols-2">
					<Field
						id="product-entitlement"
						label={m.billing_product_entitlement()}
						error={form.fields.entitlement}
					>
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
								oninput={() => form.clear('entitlement')}
							/>
						{/snippet}
					</Field>
					{#if kind === 'one_time'}
						<Field
							id="product-access"
							label={m.billing_product_access_days()}
							error={form.fields.access_days}
						>
							{#snippet children(props)}
								<Input
									{...props}
									bind:value={accessDays}
									placeholder={m.billing_product_access_forever()}
									inputmode="numeric"
									maxlength={5}
									autocomplete="off"
									class="tabular-nums"
									oninput={() => form.clear('access_days')}
								/>
							{/snippet}
						</Field>
					{/if}
				</div>
			{/if}

			<Field id="product-description" label={m.billing_product_description()}>
				{#snippet children(props)}
					<Input {...props} bind:value={description} maxlength={300} autocomplete="off" />
				{/snippet}
			</Field>
			<Dialog.Footer>
				<Dialog.Close>
					{#snippet child({ props })}
						<Button {...props} type="button" variant="outline">{m.action_cancel()}</Button>
					{/snippet}
				</Dialog.Close>
				<Button type="submit" disabled={form.pending}>
					{form.pending ? m.state_working() : editing ? m.action_save() : m.billing_product_add()}
				</Button>
			</Dialog.Footer>
		</form>
	</Dialog.Content>
</Dialog.Root>
