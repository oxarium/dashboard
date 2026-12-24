<script lang="ts">
	import { toastFailure } from '#lib/components/common/failure-toast.js';
	import { toApiError } from '#lib/api/errors.js';
	import { queryClient } from '#lib/api/query-client.js';
	import ConfirmDialog from '#lib/components/common/ConfirmDialog.svelte';
	import Card from '#lib/components/common/Card.svelte';
	import CopyButton from '#lib/components/common/CopyButton.svelte';
	import Field from '#lib/components/common/Field.svelte';
	import FormError from '#lib/components/common/FormError.svelte';
	import { FormController } from '#lib/components/common/form.svelte.js';
	import QueryError from '#lib/components/common/QueryError.svelte';
	import RowsSkeleton from '#lib/components/common/RowsSkeleton.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { Label } from '#lib/components/ui/label/index.js';
	import * as Select from '#lib/components/ui/select/index.js';
	import { useShell } from '#lib/features/shell/context.svelte.js';
	import { formatNumber } from '#lib/i18n/format.js';
	import { m } from '#lib/paraglide/messages.js';
	import { cn } from '#lib/utils.js';
	import { createQuery } from '@tanstack/svelte-query';
	import { toast } from 'svelte-sonner';
	import {
		authKeys,
		updateWorkspaceAuth,
		workspaceAuthQuery,
		type WorkspaceAuth,
		type WorkspaceAuthUpdate
	} from './api';
	import SenderDns from './SenderDns.svelte';
	import SignInState from './SignInState.svelte';
	import WaysCard from './WaysCard.svelte';

	/**
	 * Sign-in belongs to the workspace: one account for every app in it. Here an admin turns it
	 * on and decides how people sign in, who may sign up and who the emails come from.
	 */
	let { workspaceId }: { workspaceId: string } = $props();

	const shell = useShell();
	const admin = $derived(shell.can('admin'));
	const auth = createQuery(() => workspaceAuthQuery(workspaceId));
	/**
	 * Every write carries the whole document (secrets aside, which are kept when left out), so
	 * the result is the same whether the API merges a PUT or replaces with it.
	 */
	function whole(data: WorkspaceAuth): WorkspaceAuthUpdate {
		const { sender, google } = data;
		const smtpPort = PORTS.find((option) => option === sender.smtp_port);
		return {
			enabled: data.enabled,
			custom_domain: data.custom_domain?.hostname ?? null,
			signup: data.signup,
			methods: data.methods,
			...(google.client_id ? { google: { client_id: google.client_id } } : {}),
			sender:
				sender.source === 'workspace' && sender.from && sender.smtp_host && smtpPort
					? {
							from: sender.from,
							smtp_host: sender.smtp_host,
							smtp_port: smtpPort,
							...(sender.smtp_username ? { smtp_username: sender.smtp_username } : {})
						}
					: null
		};
	}
	async function change(update: WorkspaceAuthUpdate): Promise<WorkspaceAuth> {
		const current = auth.data ? whole(auth.data) : {};
		const next = await updateWorkspaceAuth(workspaceId, {
			...current,
			...update,
			methods: { ...current.methods, ...update.methods }
		});
		queryClient.setQueryData(authKeys.workspace(workspaceId), next);
		// Every project of the workspace shows what changed here.
		void queryClient.invalidateQueries({
			predicate: (query) => query.queryKey[0] === 'project' && query.queryKey[2] === 'auth'
		});
		return next;
	}

	// --- on and off
	let turning = $state(false);
	let offOpen = $state(false);
	/**
	 * The server has no mail of its own: sign-in turns on together with the workspace's sender.
	 * Known up front from `sender.source: none`, or learnt from the 422 of an older server.
	 */
	let refused = $state(false);
	const noSender = $derived(auth.data?.sender.source === 'none');
	const needsSender = $derived(refused || noSender);
	async function turnOn() {
		turning = true;
		try {
			await change({ enabled: true });
			toast.success(m.wsauth_turned_on());
		} catch (error) {
			if (toApiError(error).fields.sender) {
				refused = true;
				own = true;
			} else {
				toastFailure(error);
			}
		} finally {
			turning = false;
		}
	}

	// --- a choice applies at once
	async function apply(update: WorkspaceAuthUpdate) {
		try {
			await change(update);
		} catch (error) {
			toastFailure(error);
		}
	}
	const SIGNUP = { open: m.wsauth_signup_open, invite_only: m.wsauth_signup_invite_only };

	// --- who the emails come from
	const PORTS = [587, 465, 2525] as const;
	let own = $state(false);
	let from = $state('');
	let host = $state('');
	let port = $state<(typeof PORTS)[number]>(587);
	let username = $state('');
	let password = $state('');
	let senderEl = $state<HTMLFormElement | null>(null);
	const sender = new FormController(() => senderEl);
	async function saveSender(event: SubmitEvent) {
		event.preventDefault();
		if (!own) {
			await sender.run(async () => {
				await change({ sender: null });
				toast.success(m.enduser_saved());
			});
			return;
		}
		const errors: Record<string, string> = {};
		if (!from.trim()) errors.from = m.field_required();
		if (!/^([a-z0-9-]+\.)+[a-z0-9-]+$/i.test(host.trim()))
			errors.smtp_host = m.field_invalid_format();
		if (!sender.setFields(errors)) return;
		const turningOn = !auth.data?.enabled;
		await sender.run(
			async () => {
				await change({
					...(turningOn ? { enabled: true } : {}),
					sender: {
						from: from.trim(),
						smtp_host: host.trim(),
						smtp_port: port,
						...(username.trim() ? { smtp_username: username.trim() } : {}),
						...(password ? { smtp_password: password } : {})
					}
				});
				password = '';
				refused = false;
				toast.success(turningOn ? m.wsauth_turned_on() : m.enduser_saved());
			},
			{ fieldPrefix: 'sender.' }
		);
	}

	// --- the sign-in address may move to a domain of the workspace's own, until people sign up:
	// their sessions and the apps' settings are tied to the address.
	const locked = $derived((auth.data?.users.total ?? 0) > 0);
	let domain = $state('');
	let domainEl = $state<HTMLFormElement | null>(null);
	const custom = new FormController(() => domainEl);
	async function saveDomain(next: string | null) {
		if (next !== null && !/^(?=.{4,253}$)([a-z0-9-]+\.)+[a-z]{2,}$/.test(next)) {
			custom.setFields({ custom_domain: m.wsauth_domain_invalid() });
			return;
		}
		await custom.run(
			async () => {
				await change({ custom_domain: next });
				toast.success(m.enduser_saved());
			},
			{
				onError: (error) => {
					if (error.status !== 409) return false;
					custom.setFields({ custom_domain: m.wsauth_domain_in_use() });
					return true;
				}
			}
		);
	}
	const DOMAIN_STATUS = {
		pending_dns: m.wsauth_domain_status_pending_dns,
		issuing: m.wsauth_domain_status_issuing,
		active: m.wsauth_domain_status_active,
		failed: m.wsauth_domain_status_failed
	};

	// The forms follow the server until someone types in them.
	let seen = $state<string>();
	$effect(() => {
		const data = auth.data;
		const stamp = data ? JSON.stringify([data.sender, data.custom_domain]) : undefined;
		if (!data || stamp === seen) return;
		seen = stamp;
		own = data.sender.source !== 'instance';
		// The instance's address is not the workspace's to send from: its own form starts empty.
		from = data.sender.source === 'workspace' ? (data.sender.from ?? '') : '';
		host = data.sender.smtp_host ?? '';
		port = PORTS.find((p) => p === data.sender.smtp_port) ?? 587;
		username = data.sender.smtp_username ?? '';
		domain = data.custom_domain?.hostname ?? '';
	});
	const failure = $derived(auth.isError ? toApiError(auth.error) : undefined);
</script>

{#snippet ownSender(hasPassword: boolean)}
	<Field id="sender-from" label={m.wsauth_sender_from()} error={sender.fields.from}>
		{#snippet children(props)}
			<Input
				{...props}
				bind:value={from}
				readonly={!admin}
				placeholder="Acme <login@example.com>"
				maxlength={200}
				autocomplete="off"
				oninput={() => sender.clear('from')}
			/>
		{/snippet}
	</Field>
	<div class="grid gap-4 sm:grid-cols-[minmax(0,1fr)_7rem]">
		<Field id="sender-host" label={m.wsauth_smtp_host()} error={sender.fields.smtp_host}>
			{#snippet children(props)}
				<Input
					{...props}
					bind:value={host}
					readonly={!admin}
					placeholder="smtp.example.com"
					maxlength={253}
					autocomplete="off"
					autocapitalize="none"
					spellcheck={false}
					class="font-mono text-[13px]"
					oninput={() => sender.clear('smtp_host')}
				/>
			{/snippet}
		</Field>
		<div class="grid gap-1.5">
			<Label id="sender-port-label">{m.wsauth_smtp_port()}</Label>
			<Select.Root
				type="single"
				value={String(port)}
				disabled={!admin}
				onValueChange={(next) => (port = PORTS.find((p) => String(p) === next) ?? 587)}
			>
				<Select.Trigger class="w-full tabular-nums" aria-labelledby="sender-port-label">
					{port}
				</Select.Trigger>
				<Select.Content>
					{#each PORTS as option (option)}
						<Select.Item value={String(option)} label={String(option)}>
							{option}
						</Select.Item>
					{/each}
				</Select.Content>
			</Select.Root>
		</div>
	</div>
	{#if admin}
		<div class="grid gap-4 sm:grid-cols-2">
			<Field id="sender-username" label={m.wsauth_smtp_username()}>
				{#snippet children(props)}
					<Input {...props} bind:value={username} maxlength={200} autocomplete="off" />
				{/snippet}
			</Field>
			<Field id="sender-password" label={m.wsauth_smtp_password()}>
				{#snippet children(props)}
					<Input
						{...props}
						type="password"
						bind:value={password}
						placeholder={hasPassword ? m.wsauth_secret_kept() : ''}
						maxlength={500}
						autocomplete="new-password"
					/>
				{/snippet}
			</Field>
		</div>
	{/if}
{/snippet}

{#if auth.isPending}
	<div class="max-w-2xl"><RowsSkeleton rows={4} columns={2} /></div>
{:else if failure}
	<QueryError error={failure} retry={() => auth.refetch()} />
{:else if auth.data && !auth.data.enabled}
	<section
		class="flex max-w-2xl flex-wrap items-center gap-x-5 gap-y-3"
		aria-labelledby="signin-off"
	>
		<div class="grid min-w-48 flex-1 gap-0.5">
			<h2 id="signin-off" class="text-sm font-medium">{m.wsauth_off_title()}</h2>
			<p class="text-sm text-gray-11">{m.wsauth_off_note()}</p>
		</div>
		{#if admin && !needsSender}
			<Button disabled={turning} onclick={turnOn}>{m.wsauth_turn_on()}</Button>
		{:else if !admin}
			<p class="text-sm text-gray-11">{m.enduser_off_note()}</p>
		{/if}
	</section>
	{#if admin && needsSender}
		<section class="mt-8 max-w-2xl" aria-labelledby="signin-sender">
			<h2 id="signin-sender" class="text-sm font-medium">{m.wsauth_sender_needed_title()}</h2>
			<p class="mb-4 text-sm text-gray-11">{m.wsauth_sender_needed_note()}</p>
			<form bind:this={senderEl} onsubmit={saveSender} novalidate class="grid gap-4">
				<FormError message={sender.error} />
				{@render ownSender(auth.data.sender.has_smtp_password)}
				<div>
					<Button type="submit" disabled={sender.pending}>
						{sender.pending ? m.state_saving() : m.wsauth_turn_on()}
					</Button>
				</div>
			</form>
		</section>
	{/if}
{:else if auth.data}
	{@const data = auth.data}
	<!-- The ways in and who may join are the work here: the wide column. The address, the sender
	     and switching off stand beside them. One column below 1024 px, the switch-off last. -->
	<div class="grid items-start gap-6 lg:grid-cols-[minmax(0,3fr)_minmax(22rem,2fr)]">
		<div class="grid min-w-0 gap-6">
			{#if shell.has('auth_providers')}
				<WaysCard {workspaceId} {admin} />
			{/if}
			<Card title={m.wsauth_signup_card()}>
				<div class="flex flex-wrap items-center gap-3">
					<Label id="signin-signup-label" class="flex-1 font-normal">{m.wsauth_signup()}</Label>
					<Select.Root
						type="single"
						value={data.signup}
						disabled={!admin}
						onValueChange={(next) => apply({ signup: next as WorkspaceAuth['signup'] })}
					>
						<Select.Trigger class="w-48" aria-labelledby="signin-signup-label">
							{SIGNUP[data.signup]()}
						</Select.Trigger>
						<Select.Content>
							{#each ['open', 'invite_only'] as const as option (option)}
								<Select.Item value={option} label={SIGNUP[option]()}>
									{SIGNUP[option]()}
								</Select.Item>
							{/each}
						</Select.Content>
					</Select.Root>
				</div>
			</Card>
		</div>
		<div class="grid min-w-0 gap-6">
			<Card title={m.wsauth_address()}>
				{#snippet actions()}
					<SignInState {workspaceId} />
				{/snippet}
				<div class="grid gap-3">
					<div class="grid gap-1">
						<div class="flex flex-wrap items-center gap-x-1">
							<span class="min-w-0 truncate font-mono text-[13px]">{data.login_url}</span>
							{#if data.login_url}
								<CopyButton value={data.login_url} variant="ghost" size="icon-sm" />
							{/if}
							<span class="w-full text-[13px] text-gray-11">
								{m.wsauth_users({ count: formatNumber(data.users.total) })}
							</span>
						</div>
					</div>
					{#if locked}
						<div class="grid gap-1.5 text-[13px] text-gray-11">
							{#if data.custom_domain}
								<p class="font-mono text-foreground">{data.custom_domain.hostname}</p>
							{/if}
							<p>{m.wsauth_domain_in_use()}</p>
						</div>
					{:else}
						<form
							bind:this={domainEl}
							novalidate
							class="grid gap-2"
							onsubmit={(event) => {
								event.preventDefault();
								void saveDomain(domain.trim().toLowerCase());
							}}
						>
							<Label for="signin-domain">{m.wsauth_domain()}</Label>
							<div class="flex flex-wrap gap-2">
								<Input
									id="signin-domain"
									bind:value={domain}
									placeholder="login.example.com"
									readonly={!admin}
									inputmode="url"
									autocomplete="off"
									autocapitalize="none"
									spellcheck={false}
									maxlength={253}
									class="min-w-48 flex-1 font-mono text-[13px]"
									aria-invalid={custom.fields.custom_domain ? true : undefined}
									aria-describedby={custom.fields.custom_domain ? 'signin-domain-error' : undefined}
									oninput={() => custom.clear('custom_domain')}
								/>
								{#if admin}
									<Button
										type="submit"
										variant="outline"
										disabled={custom.pending ||
											!domain.trim() ||
											domain.trim() === data.custom_domain?.hostname}
									>
										{m.action_save()}
									</Button>
									{#if data.custom_domain}
										<Button
											type="button"
											variant="ghost"
											disabled={custom.pending}
											onclick={() => saveDomain(null)}
										>
											{m.wsauth_domain_remove()}
										</Button>
									{/if}
								{/if}
							</div>
							{#if custom.fields.custom_domain ?? custom.error}
								<p id="signin-domain-error" class="text-sm text-danger-text" role="alert">
									{custom.fields.custom_domain ?? custom.error}
								</p>
							{/if}
						</form>
					{/if}
					{#if data.custom_domain}
						<div class="grid gap-2">
							<p class="text-[13px]">{DOMAIN_STATUS[data.custom_domain.status]()}</p>
							{#if data.custom_domain.status !== 'active'}
								<ul class="grid gap-1.5">
									{#each data.custom_domain.dns_records ?? [] as record, i (i)}
										<li class="flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-[13px]">
											<span class="font-medium">{record.type}</span>
											<span class="min-w-0 truncate">{record.name}</span>
											<span class="min-w-0 flex-1 truncate text-gray-11">{record.value}</span>
											<CopyButton value={record.value} variant="ghost" size="icon-sm" />
										</li>
									{/each}
								</ul>
							{/if}
						</div>
					{/if}
				</div>
			</Card>

			<Card title={m.wsauth_sender()}>
				<form bind:this={senderEl} onsubmit={saveSender} novalidate class="grid gap-4">
					<FormError message={sender.error} />
					<div role="radiogroup" aria-label={m.wsauth_sender()} class="grid gap-2">
						{#each [{ value: false, label: m.wsauth_sender_instance() }, { value: true, label: m.wsauth_sender_own() }] as option (option.value)}
							<label
								class={cn(
									'flex min-h-10 items-center gap-2.5 rounded-lg border px-3 py-2 text-sm has-focus-visible:ring-2 has-focus-visible:ring-ring',
									admin && 'cursor-pointer',
									own === option.value
										? 'border-accent-line bg-accent-subtle font-medium'
										: 'border-line text-gray-11'
								)}
							>
								<input
									type="radio"
									name="sender-source"
									class="sr-only"
									checked={own === option.value}
									disabled={!admin || (!option.value && noSender)}
									onchange={() => (own = option.value)}
								/>
								{option.label}
							</label>
						{/each}
					</div>
					{#if noSender}
						<p class="text-sm text-warning-text">{m.wsauth_sender_none_note()}</p>
					{/if}
					{#if own}{@render ownSender(data.sender.has_smtp_password)}{/if}
					{#if admin}
						<div>
							<Button
								type="submit"
								disabled={sender.pending || (!own && data.sender.source === 'instance')}
							>
								{sender.pending ? m.state_saving() : m.action_save()}
							</Button>
						</div>
					{/if}
				</form>
			</Card>
			{#if admin && !noSender}
				<SenderDns {workspaceId} from={data.sender.from} />
			{/if}

			{#if admin}
				<!-- What cannot be undone lightly: the last card. -->
				<Card title={m.wsauth_turn_off_title()} danger>
					<div class="flex flex-wrap items-center gap-4">
						<p class="min-w-0 flex-1 text-sm text-gray-11">{m.wsauth_turn_off_body()}</p>
						<Button variant="destructive" onclick={() => (offOpen = true)}>
							{m.wsauth_turn_off_action()}
						</Button>
					</div>
				</Card>
				<ConfirmDialog
					bind:open={offOpen}
					title="{m.wsauth_turn_off_title()}: {shell.workspace?.name ?? ''}"
					description={m.wsauth_turn_off_body()}
					confirmLabel={m.wsauth_turn_off_action()}
					onConfirm={() => change({ enabled: false })}
				/>
			{/if}
		</div>
	</div>
{/if}
