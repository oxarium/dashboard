<script lang="ts">
	import { queryClient } from '#lib/api/query-client.js';
	import Card from '#lib/components/common/Card.svelte';
	import ConfirmDialog from '#lib/components/common/ConfirmDialog.svelte';
	import CopyButton from '#lib/components/common/CopyButton.svelte';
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
	import PencilIcon from '@lucide/svelte/icons/pencil';
	import Trash2Icon from '@lucide/svelte/icons/trash-2';
	import { createQuery } from '@tanstack/svelte-query';
	import { toast } from 'svelte-sonner';
	import {
		billingKeys,
		connectionsQuery,
		type BillingOwner,
		deleteConnection,
		PROVIDER_SPEC,
		PROVIDERS,
		putConnection,
		type Connection,
		type PaymentMode,
		type Provider
	} from './api';
	import ConnectionLine from './ConnectionLine.svelte';
	import { CREDENTIAL, METHOD, PROVIDER } from './labels';

	/**
	 * Where the money goes. A project uses its own connections when it has any, otherwise the
	 * workspace's; `mode` is what the selected environment takes (production: live). For the
	 * workspace itself there is no environment: its defaults are listed for both modes.
	 */
	let { owner, mode: current = 'live' }: { owner: BillingOwner; mode?: PaymentMode } = $props();
	const project = $derived(owner.kind === 'project');

	const shell = useShell();
	const admin = $derived(shell.can('admin'));
	// What is connected, beside the form that connects; only an admin has the form.
	const frame = $derived(admin ? 'xl:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]' : 'max-w-2xl');
	const connections = createQuery(() => connectionsQuery(owner));
	// A workspace default reaches every project that has none of its own.
	const refresh = () =>
		queryClient.invalidateQueries(
			project
				? { queryKey: billingKeys.all(owner.id) }
				: { predicate: (query) => query.queryKey[2] === 'billing' }
		);

	// --- what a checkout would use in this environment, method by method
	const routes = $derived(
		(connections.data?.in_effect ?? []).filter((route) => route.mode === current)
	);
	const inherited = $derived(routes.some((route) => route.scope === 'workspace'));

	// --- the form: one connection per provider and mode
	let provider = $state<Provider>('midtrans');
	// The environment decides which mode is worth setting up first.
	let mode = $derived<PaymentMode>(current);
	let secrets = $state<Record<string, string>>({});
	let bankName = $state('');
	let accountNumber = $state('');
	let accountHolder = $state('');
	let formEl = $state<HTMLFormElement | null>(null);
	const form = new FormController(() => formEl);
	const existing = $derived(
		connections.data?.data.find((item) => item.provider === provider && item.mode === mode)
	);
	const spec = $derived(PROVIDER_SPEC[provider]);

	function pick(next: Provider, nextMode: PaymentMode = mode) {
		provider = next;
		mode = nextMode;
		secrets = {};
		const bank = connections.data?.data.find(
			(item) => item.provider === next && item.mode === nextMode
		)?.bank;
		bankName = bank?.name ?? '';
		accountNumber = bank?.account_number ?? '';
		accountHolder = bank?.account_holder ?? '';
		form.error = undefined;
		form.fields = {};
	}
	function edit(connection: Connection) {
		pick(connection.provider, connection.mode);
		formEl?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
		formEl?.querySelector<HTMLElement>('input:not([type="radio"])')?.focus({ preventScroll: true });
	}

	async function submit(event: SubmitEvent) {
		event.preventDefault();
		const manual = provider === 'manual';
		const errors: Record<string, string> = {};
		if (manual) {
			if (!bankName.trim()) errors['bank.name'] = m.field_required();
			if (!accountNumber.trim()) errors['bank.account_number'] = m.field_required();
			if (!accountHolder.trim()) errors['bank.account_holder'] = m.field_required();
		}
		const credentials: Record<string, string> = {};
		for (const secret of spec.credentials) {
			const value = (secrets[secret.name] ?? '').trim();
			if (value) credentials[secret.name] = value;
			else if (!secret.optional && !existing?.has_credentials)
				errors[`credentials.${secret.name}`] = m.field_required();
		}
		if (!form.setFields(errors)) return;
		const chosen = provider;
		await form.run(
			async () => {
				await putConnection(owner, chosen, mode, {
					enabled: true,
					...(manual
						? {
								bank: {
									name: bankName.trim(),
									account_number: accountNumber.trim(),
									account_holder: accountHolder.trim()
								}
							}
						: {}),
					...(Object.keys(credentials).length > 0 ? { credentials } : {})
				});
				// A key is never kept on screen once it is sent.
				secrets = {};
				await refresh();
				toast.success(m.billing_connection_saved({ provider: PROVIDER[chosen]() }));
			},
			{
				onError: (error) => {
					if (error.problem !== 'connection_check_failed') return false;
					form.error = m.billing_connection_refused({ provider: PROVIDER[chosen]() });
					return true;
				}
			}
		);
	}

	let removing = $state<Connection>();
	let removeOpen = $state(false);
	async function remove(connection: Connection) {
		await deleteConnection(owner, connection.provider, connection.mode);
		await refresh();
		toast.success(m.billing_connection_removed());
	}
	const modeLabel = (value: PaymentMode) =>
		value === 'live' ? m.billing_mode_live() : m.billing_mode_test();
</script>

{#if connections.isPending}
	<div class={['grid items-start gap-6', frame]} aria-busy="true">
		<Skeleton class="h-24" />
		<Skeleton class="h-72" />
	</div>
{:else if connections.isError}
	<QueryError error={connections.error} retry={() => connections.refetch()} />
{:else}
	{@const own = connections.data.data}
	<div class={['grid items-start gap-6', frame]}>
		<div class="grid min-w-0 gap-6">
			{#if project}
				<Card title={m.billing_in_effect({ mode: modeLabel(current) })} flush>
					{#snippet actions()}
						{#if inherited}
							<span class="text-[13px] text-gray-11">{m.billing_from_workspace()}</span>
						{/if}
					{/snippet}
					{#if routes.length === 0}
						<p class="flex min-h-11 items-center px-5 py-2 text-sm">
							{m.billing_no_connection_mode({ mode: modeLabel(current) })}
						</p>
					{:else}
						<ul class="rows" aria-label={m.billing_in_effect({ mode: modeLabel(current) })}>
							{#each routes as route (route.method)}
								<li class="row text-sm">
									<span class="flex-1">{METHOD[route.method]()}</span>
									<span class="font-medium">{PROVIDER[route.provider]()}</span>
								</li>
							{/each}
						</ul>
					{/if}
					{#if !admin && own.length === 0}
						<p class="border-t border-line px-5 py-3 text-[13px] text-gray-11">
							{m.billing_connection_admin()}
						</p>
					{/if}
				</Card>
			{/if}

			{#if own.length > 0 || !project}
				<Card
					title={project ? m.billing_own_connections() : m.billing_ws_providers()}
					count={own.length > 0 ? String(own.length) : undefined}
					flush
				>
					{#if own.length === 0}
						<p class="flex min-h-11 items-center px-5 py-2 text-sm text-gray-11">
							{m.billing_no_connection()}
						</p>
					{:else}
						<ul
							class="rows"
							aria-label={project ? m.billing_own_connections() : m.billing_ws_connections()}
						>
							{#each own as connection (connection.id)}
								<li class="row grid gap-2 py-3">
									<div class="flex flex-wrap items-center gap-x-3 gap-y-1">
										<ConnectionLine {connection} />
										{#if admin}
											<div class="flex items-center gap-1">
												<Button
													variant="ghost"
													size="icon-sm"
													aria-label={m.billing_connection_edit_named({
														provider: PROVIDER[connection.provider](),
														mode: modeLabel(connection.mode)
													})}
													onclick={() => edit(connection)}
												>
													<PencilIcon aria-hidden="true" />
												</Button>
												<Button
													variant="ghost"
													size="icon-sm"
													aria-label={m.billing_connection_remove_named({
														provider: PROVIDER[connection.provider](),
														mode: modeLabel(connection.mode)
													})}
													onclick={() => {
														removing = connection;
														removeOpen = true;
													}}
												>
													<Trash2Icon aria-hidden="true" />
												</Button>
											</div>
										{/if}
									</div>
									{#if connection.status === 'error' && connection.status_message}
										<p class="text-[13px] text-danger-text">{connection.status_message}</p>
									{/if}
									{#if connection.bank}
										<dl class="grid grid-cols-[auto_minmax(0,1fr)] gap-x-6 gap-y-1 text-[13px]">
											<dt class="text-gray-11">{m.billing_bank_name()}</dt>
											<dd>{connection.bank.name}</dd>
											<dt class="text-gray-11">{m.billing_bank_account()}</dt>
											<dd class="font-mono">{connection.bank.account_number}</dd>
											<dt class="text-gray-11">{m.billing_bank_holder()}</dt>
											<dd>{connection.bank.account_holder}</dd>
										</dl>
									{/if}
									{#if connection.notification_url}
										<div class="grid gap-1">
											<span class="text-[13px] text-gray-11">
												{m.billing_notification_url({ provider: PROVIDER[connection.provider]() })}
											</span>
											<div class="flex items-center gap-2">
												<span class="min-w-0 truncate font-mono text-[13px]">
													{connection.notification_url}
												</span>
												<CopyButton
													value={connection.notification_url}
													variant="ghost"
													size="icon-sm"
												/>
											</div>
										</div>
									{/if}
									<p class="text-[13px] text-gray-11">
										{m.billing_connection_updated()}
										<RelativeTime iso={connection.updated_at} />
									</p>
								</li>
							{/each}
						</ul>
					{/if}
					{#if !admin}
						<p class="border-t border-line px-5 py-3 text-[13px] text-gray-11">
							{m.billing_connection_admin()}
						</p>
					{/if}
				</Card>
			{/if}
		</div>

		{#if admin}
			<Card title={existing ? m.billing_connection_change() : m.billing_connect()}>
				<form bind:this={formEl} onsubmit={submit} novalidate class="grid gap-4">
					<FormError message={form.error} calm={form.calm} />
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
									onchange={() => pick(option)}
								/>
								{PROVIDER[option]()}
							</label>
						{/each}
					</fieldset>

					<fieldset class="grid gap-1.5">
						<legend class="mb-1.5 text-sm font-medium">{m.billing_connection_mode()}</legend>
						<div class="picks">
							{#each ['live', 'test'] as const as option (option)}
								<label class="pick">
									<input
										type="radio"
										name="mode"
										value={option}
										checked={mode === option}
										class="sr-only"
										onchange={() => pick(provider, option)}
									/>
									{modeLabel(option)}
								</label>
							{/each}
						</div>
					</fieldset>

					{#if provider === 'manual'}
						<div class="grid gap-4 sm:grid-cols-2">
							<Field id="bank-name" label={m.billing_bank_name()} error={form.fields['bank.name']}>
								{#snippet children(props)}
									<Input
										{...props}
										bind:value={bankName}
										maxlength={60}
										autocomplete="off"
										oninput={() => form.clear('bank.name')}
									/>
								{/snippet}
							</Field>
							<Field
								id="bank-account"
								label={m.billing_bank_account()}
								error={form.fields['bank.account_number']}
							>
								{#snippet children(props)}
									<Input
										{...props}
										bind:value={accountNumber}
										inputmode="numeric"
										maxlength={40}
										autocomplete="off"
										class="font-mono text-[13px]"
										oninput={() => form.clear('bank.account_number')}
									/>
								{/snippet}
							</Field>
							<Field
								id="bank-holder"
								label={m.billing_bank_holder()}
								error={form.fields['bank.account_holder']}
								class="sm:col-span-2"
							>
								{#snippet children(props)}
									<Input
										{...props}
										bind:value={accountHolder}
										maxlength={100}
										autocomplete="off"
										oninput={() => form.clear('bank.account_holder')}
									/>
								{/snippet}
							</Field>
						</div>
					{:else}
						{#each spec.credentials as secret (provider + secret.name)}
							<Field
								id="credential-{secret.name}"
								label={CREDENTIAL[secret.name]?.() ?? secret.name}
								error={form.fields[`credentials.${secret.name}`]}
							>
								{#snippet children(props)}
									<PasswordInput
										{...props}
										bind:value={
											() => secrets[secret.name] ?? '', (value) => (secrets[secret.name] = value)
										}
										placeholder={existing?.has_credentials ? m.wsauth_secret_kept() : ''}
										autocomplete="new-password"
										maxlength={500}
										spellcheck={false}
										class="font-mono text-[13px]"
										oninput={() => form.clear(`credentials.${secret.name}`)}
									/>
								{/snippet}
							</Field>
						{/each}
					{/if}
					<div>
						<Button type="submit" disabled={form.pending}>
							{form.pending
								? m.state_working()
								: existing
									? m.action_save()
									: m.billing_connection_save()}
						</Button>
					</div>
				</form>
			</Card>
		{/if}
	</div>

	{#if removing}
		{@const connection = removing}
		<ConfirmDialog
			bind:open={removeOpen}
			title={project
				? m.billing_connection_follow_title({
						provider: `${PROVIDER[connection.provider]()} (${modeLabel(connection.mode)})`,
						project: owner.name
					})
				: m.billing_connection_remove_title({
						provider: `${PROVIDER[connection.provider]()} (${modeLabel(connection.mode)})`,
						workspace: owner.name
					})}
			description={project
				? m.billing_connection_follow_body()
				: m.billing_connection_remove_ws_body()}
			confirmLabel={m.action_remove()}
			onConfirm={() => remove(connection)}
		/>
	{/if}
{/if}
