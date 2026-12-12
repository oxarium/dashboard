<script lang="ts">
	import { queryClient } from '#lib/api/query-client.js';
	import ConfirmDialog from '#lib/components/common/ConfirmDialog.svelte';
	import Field from '#lib/components/common/Field.svelte';
	import FormError from '#lib/components/common/FormError.svelte';
	import { FormController } from '#lib/components/common/form.svelte.js';
	import PasswordInput from '#lib/components/common/PasswordInput.svelte';
	import QueryError from '#lib/components/common/QueryError.svelte';
	import RelativeTime from '#lib/components/common/RelativeTime.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { Skeleton } from '#lib/components/ui/skeleton/index.js';
	import { useShell } from '#lib/features/shell/context.svelte.js';
	import { m } from '#lib/paraglide/messages.js';
	import { cn } from '#lib/utils.js';
	import { createQuery } from '@tanstack/svelte-query';
	import { toast } from 'svelte-sonner';
	import {
		billingKeys,
		billingSummaryQuery,
		PROVIDERS,
		setConnection,
		type BillingSummary,
		type Provider
	} from './api';
	import ConnectionLine from './ConnectionLine.svelte';
	import { PROVIDER } from './labels';

	/** Where the money goes: the project's own provider, or the workspace's. */
	let { projectId, projectName }: { projectId: string; projectName: string } = $props();

	const shell = useShell();
	const admin = $derived(shell.can('admin'));
	const summary = createQuery(() => billingSummaryQuery(projectId));
	const store = (next: BillingSummary) => {
		queryClient.setQueryData(billingKeys.summary(projectId), next);
		void queryClient.invalidateQueries({ queryKey: billingKeys.all(projectId) });
	};

	let provider = $state<Provider>('midtrans');
	let mode = $state<'live' | 'test'>('live');
	let secretKey = $state('');
	let bankName = $state('');
	let accountNumber = $state('');
	let accountHolder = $state('');
	let formEl = $state<HTMLFormElement | null>(null);
	const form = new FormController(() => formEl);

	async function submit(event: SubmitEvent) {
		event.preventDefault();
		const manual = provider === 'manual';
		const errors: Record<string, string> = {};
		if (manual) {
			if (!bankName.trim()) errors.bank_name = m.field_required();
			if (!accountNumber.trim()) errors.account_number = m.field_required();
			if (!accountHolder.trim()) errors.account_holder = m.field_required();
		} else if (secretKey.trim().length < 8) {
			errors.secret_key = m.billing_connection_key_short();
		}
		if (!form.setFields(errors)) return;
		const chosen = provider;
		await form.run(async () => {
			store(
				await setConnection(
					projectId,
					manual
						? {
								provider: chosen,
								mode: 'live',
								bank: {
									name: bankName.trim(),
									account_number: accountNumber.trim(),
									account_holder: accountHolder.trim()
								}
							}
						: { provider: chosen, mode, secret_key: secretKey.trim() }
				)
			);
			// The key is never kept on screen once it is sent.
			secretKey = '';
			toast.success(m.billing_connection_saved({ provider: PROVIDER[chosen]() }));
		});
	}

	let followOpen = $state(false);
	async function follow() {
		const next = await setConnection(projectId, null);
		store(next);
		toast.success(m.billing_connection_removed());
	}
</script>

{#if summary.isPending}
	<div class="grid max-w-2xl gap-4" aria-busy="true">
		<Skeleton class="h-14 rounded-xl" />
		<Skeleton class="h-72 rounded-xl" />
	</div>
{:else if summary.isError}
	<QueryError error={summary.error} retry={() => summary.refetch()} />
{:else}
	{@const connection = summary.data.connection}
	<div class="grid max-w-2xl gap-5">
		{#if connection}
			<section class="card" aria-label={m.billing_tab_connection()}>
				<div class="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3">
					<ConnectionLine {connection} />
				</div>
				{#if connection.bank}
					<dl
						class="grid grid-cols-[auto_minmax(0,1fr)] gap-x-6 gap-y-1 border-t border-line px-4 py-3 text-[13px]"
					>
						<dt class="text-gray-11">{m.billing_bank_name()}</dt>
						<dd>{connection.bank.name}</dd>
						<dt class="text-gray-11">{m.billing_bank_account()}</dt>
						<dd class="font-mono">{connection.bank.account_number}</dd>
						<dt class="text-gray-11">{m.billing_bank_holder()}</dt>
						<dd>{connection.bank.account_holder}</dd>
					</dl>
				{/if}
				<div
					class="flex flex-wrap items-center gap-x-3 gap-y-2 border-t border-line px-4 py-2.5 text-[13px] text-gray-11"
				>
					<span>{m.billing_connection_updated()} <RelativeTime iso={connection.updated_at} /></span>
					{#if admin && connection.source === 'project'}
						<Button variant="outline" size="sm" class="ml-auto" onclick={() => (followOpen = true)}>
							{m.billing_connection_follow()}
						</Button>
					{/if}
				</div>
			</section>
		{/if}

		{#if admin}
			<section class="card px-4 py-4" aria-labelledby="connect-heading">
				<h2 id="connect-heading" class="mb-3 text-base font-semibold">
					{connection ? m.billing_connection_change() : m.billing_connect()}
				</h2>
				<form bind:this={formEl} onsubmit={submit} novalidate class="grid gap-4">
					<FormError message={form.error} />
					<fieldset class="grid grid-cols-2 gap-2 sm:grid-cols-4">
						<legend class="sr-only">{m.billing_tab_connection()}</legend>
						{#each PROVIDERS as option (option)}
							<label
								class={cn(
									'flex h-11 cursor-pointer items-center justify-center rounded-lg border px-3 text-center text-sm font-medium transition-colors has-focus-visible:ring-2 has-focus-visible:ring-ring',
									provider === option
										? 'border-accent-line bg-accent-subtle text-accent-text'
										: 'border-line bg-card text-gray-11 hover:text-foreground'
								)}
							>
								<input
									type="radio"
									name="provider"
									value={option}
									checked={provider === option}
									class="sr-only"
									onchange={() => {
										provider = option;
										form.setFields({});
									}}
								/>
								{PROVIDER[option]()}
							</label>
						{/each}
					</fieldset>

					{#if provider === 'manual'}
						<div class="grid gap-4 sm:grid-cols-2">
							<Field id="bank-name" label={m.billing_bank_name()} error={form.fields.bank_name}>
								{#snippet children(props)}
									<Input
										{...props}
										bind:value={bankName}
										maxlength={64}
										autocomplete="off"
										oninput={() => form.clear('bank_name')}
									/>
								{/snippet}
							</Field>
							<Field
								id="bank-account"
								label={m.billing_bank_account()}
								error={form.fields.account_number}
							>
								{#snippet children(props)}
									<Input
										{...props}
										bind:value={accountNumber}
										inputmode="numeric"
										maxlength={34}
										autocomplete="off"
										class="font-mono text-[13px]"
										oninput={() => form.clear('account_number')}
									/>
								{/snippet}
							</Field>
							<Field
								id="bank-holder"
								label={m.billing_bank_holder()}
								error={form.fields.account_holder}
								class="sm:col-span-2"
							>
								{#snippet children(props)}
									<Input
										{...props}
										bind:value={accountHolder}
										maxlength={100}
										autocomplete="off"
										oninput={() => form.clear('account_holder')}
									/>
								{/snippet}
							</Field>
						</div>
					{:else}
						<fieldset class="grid gap-1.5">
							<legend class="mb-1.5 text-sm font-medium">{m.billing_connection_mode()}</legend>
							<div class="inline-flex w-fit gap-0.5 rounded-[11px] well p-[3px]">
								{#each ['live', 'test'] as const as option (option)}
									<label
										class={cn(
											'inline-flex h-7 cursor-pointer items-center rounded-lg border border-transparent px-3 text-[13px] text-gray-11 has-focus-visible:ring-2 has-focus-visible:ring-ring',
											mode === option &&
												'border-line bg-card font-medium text-foreground shadow-[var(--elev-xs),var(--edge)]'
										)}
									>
										<input
											type="radio"
											name="mode"
											value={option}
											checked={mode === option}
											class="sr-only"
											onchange={() => (mode = option)}
										/>
										{option === 'live' ? m.billing_mode_live() : m.billing_mode_test()}
									</label>
								{/each}
							</div>
						</fieldset>
						<Field
							id="secret-key"
							label={m.billing_connection_key()}
							error={form.fields.secret_key}
							hint={m.billing_connection_key_hint()}
						>
							{#snippet children(props)}
								<PasswordInput
									{...props}
									bind:value={secretKey}
									autocomplete="new-password"
									maxlength={300}
									spellcheck={false}
									class="font-mono text-[13px]"
									oninput={() => form.clear('secret_key')}
								/>
							{/snippet}
						</Field>
					{/if}
					<div>
						<Button type="submit" disabled={form.pending}>
							{form.pending ? m.state_working() : m.billing_connection_save()}
						</Button>
					</div>
				</form>
			</section>
		{:else}
			<p class="text-sm text-gray-11">{m.billing_connection_admin()}</p>
		{/if}
	</div>

	{#if connection}
		<ConfirmDialog
			bind:open={followOpen}
			title={m.billing_connection_follow_title({
				provider: PROVIDER[connection.provider](),
				project: projectName
			})}
			description={m.billing_connection_follow_body()}
			confirmLabel={m.action_remove()}
			onConfirm={follow}
		/>
	{/if}
{/if}
