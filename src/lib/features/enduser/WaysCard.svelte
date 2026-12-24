<script lang="ts">
	import { queryClient } from '#lib/api/query-client.js';
	import Card from '#lib/components/common/Card.svelte';
	import ConfirmDialog from '#lib/components/common/ConfirmDialog.svelte';
	import CopyButton from '#lib/components/common/CopyButton.svelte';
	import Field from '#lib/components/common/Field.svelte';
	import FormError from '#lib/components/common/FormError.svelte';
	import { FormController } from '#lib/components/common/form.svelte.js';
	import QueryError from '#lib/components/common/QueryError.svelte';
	import RowsSkeleton from '#lib/components/common/RowsSkeleton.svelte';
	import Switch from '#lib/components/common/Switch.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import * as Table from '#lib/components/ui/table/index.js';
	import { Textarea } from '#lib/components/ui/textarea/index.js';
	import { m } from '#lib/paraglide/messages.js';
	import ChevronDownIcon from '@lucide/svelte/icons/chevron-down';
	import { createQuery } from '@tanstack/svelte-query';
	import { toast } from 'svelte-sonner';
	import { authKeys } from './api';
	import { METHOD } from './labels';
	import ListField from './ListField.svelte';
	import {
		addProvider,
		APP_LIMITS,
		removeProvider,
		takesIdTokens,
		updateWay,
		wayKeys,
		waysQuery,
		type Way,
		type WayUpdate
	} from './providers';

	/**
	 * Every way into the workspace's sign-in in one table: the built-in ones, the providers and
	 * the workspace's own. Each row says its state in a word and which projects turned it off;
	 * "Set up" opens its form.
	 */
	let { workspaceId, admin }: { workspaceId: string; admin: boolean } = $props();

	const ways = createQuery(() => waysQuery(workspaceId));
	const name = (way: Way) =>
		way.kind === 'builtin' ? METHOD[way.key as 'email_code' | 'password']() : (way.name ?? way.key);
	const on = $derived((ways.data ?? []).filter((way) => way.enabled).length);
	const STATE = {
		on: { label: m.wsauth_way_on, dot: 'dot text-moss' },
		off: { label: m.wsauth_way_off, dot: 'dot text-gray-9' },
		unset: { label: m.wsauth_way_unset, dot: 'dot dot-hollow text-gray-9' }
	};
	const wayState = (way: Way) => (way.enabled ? 'on' : way.configured ? 'off' : 'unset');

	async function settled(next?: Way) {
		if (next)
			queryClient.setQueryData<Way[]>(wayKeys.all(workspaceId), (list) =>
				list?.map((way) => (way.key === next.key ? next : way))
			);
		await queryClient.invalidateQueries({ queryKey: wayKeys.all(workspaceId) });
		// The workspace's own document and every project show the ways it offers.
		void queryClient.invalidateQueries({ queryKey: authKeys.workspace(workspaceId) });
		void queryClient.invalidateQueries({
			predicate: (query) => query.queryKey[0] === 'project' && query.queryKey[2] === 'auth'
		});
	}

	// --- one form for a way: set it up, turn it on or off
	let open = $state(false);
	let editing = $state<Way>();
	let enabled = $state(false);
	let clientId = $state('');
	let secret = $state('');
	let teamId = $state('');
	let keyId = $state('');
	let providerName = $state('');
	let issuer = $state('');
	// For apps: native sign-in with the provider's ID token, and what an app may ask of it.
	let clientIds = $state<string[]>([]);
	let withoutNonce = $state(false);
	let scopes = $state<string[]>([]);
	let appTokens = $state(false);
	let formEl = $state<HTMLFormElement | null>(null);
	const form = new FormController(() => formEl);
	const apple = $derived(editing?.key === 'apple');
	const adding = $derived(open && !editing);

	function start(way?: Way) {
		editing = way;
		enabled = way ? way.enabled : true;
		clientId = way?.client_id ?? '';
		secret = '';
		teamId = way?.team_id ?? '';
		keyId = way?.key_id ?? '';
		providerName = way?.name ?? '';
		issuer = way?.issuer ?? '';
		clientIds = [...(way?.extra_client_ids ?? [])];
		withoutNonce = way?.id_token_without_nonce ?? false;
		scopes = [...(way?.app_scopes ?? [])];
		appTokens = way?.app_tokens ?? false;
		form.fields = {};
		form.error = undefined;
		open = true;
	}

	async function save(event: SubmitEvent) {
		event.preventDefault();
		const way = editing;
		const errors: Record<string, string> = {};
		const needsClient = !way || way.kind !== 'builtin';
		if (!way) {
			if (!providerName.trim()) errors.name = m.field_required();
			if (!/^https:\/\/\S+$/.test(issuer.trim())) errors.issuer = m.wsauth_issuer_invalid();
		}
		if (needsClient && enabled) {
			if (!clientId.trim()) errors.client_id = m.field_required();
			if (!secret && !way?.has_client_secret) errors.client_secret = m.field_required();
			if (apple && !teamId.trim()) errors.team_id = m.field_required();
			if (apple && !keyId.trim()) errors.key_id = m.field_required();
		}
		if (!form.setFields(errors)) return;
		await form.run(
			async () => {
				if (!way) {
					await settled(
						await addProvider(workspaceId, {
							name: providerName.trim(),
							issuer: issuer.trim(),
							client_id: clientId.trim(),
							client_secret: secret
						})
					);
				} else {
					const body: WayUpdate = { enabled };
					if (needsClient) {
						body.client_id = clientId.trim();
						if (secret) body.client_secret = secret;
						if (apple) Object.assign(body, { team_id: teamId.trim(), key_id: keyId.trim() });
						Object.assign(body, { app_scopes: scopes, app_tokens: appTokens });
						if (takesIdTokens(way))
							Object.assign(body, {
								extra_client_ids: clientIds,
								id_token_without_nonce: withoutNonce
							});
					}
					await settled(await updateWay(workspaceId, way.key, body));
				}
				open = false;
				toast.success(m.enduser_saved());
			},
			{
				onError: (error) => {
					if (error.fields.enabled) {
						form.error = m.enduser_method_last();
						return true;
					}
					return false;
				}
			}
		);
	}

	let removeOpen = $state(false);
</script>

<Card title={m.enduser_methods()} flush class="min-w-0">
	{#snippet actions()}
		{#if admin}
			<Button variant="outline" size="sm" onclick={() => start()}>{m.wsauth_provider_add()}</Button>
		{/if}
	{/snippet}
	{#if ways.isPending}
		<div class="p-5"><RowsSkeleton rows={6} columns={3} /></div>
	{:else if ways.isError}
		<div class="p-5"><QueryError error={ways.error} retry={() => ways.refetch()} /></div>
	{:else}
		<Table.Root>
			<Table.Header>
				<Table.Row class="hover:bg-transparent">
					<Table.Head>{m.field_name()}</Table.Head>
					<Table.Head>{m.field_status()}</Table.Head>
					<Table.Head class="hidden sm:table-cell">{m.wsauth_col_off_in()}</Table.Head>
					{#if admin}
						<Table.Head class="w-24"><span class="sr-only">{m.field_actions()}</span></Table.Head>
					{/if}
				</Table.Row>
			</Table.Header>
			<Table.Body>
				{#each ways.data ?? [] as way (way.key)}
					{@const s = STATE[wayState(way)]}
					<Table.Row data-testid="way-{way.key}">
						<Table.Cell class="font-medium">{name(way)}</Table.Cell>
						<Table.Cell>
							<span class="inline-flex items-center gap-2 whitespace-nowrap">
								<span class={s.dot} aria-hidden="true"></span>
								{s.label()}
							</span>
						</Table.Cell>
						<Table.Cell class="hidden text-gray-11 sm:table-cell">
							{way.off_in.length > 0 ? way.off_in.map((project) => project.name).join(', ') : '—'}
						</Table.Cell>
						{#if admin}
							<Table.Cell class="text-right">
								<Button
									variant="outline"
									size="sm"
									aria-label={m.wsauth_way_set_named({ name: name(way) })}
									onclick={() => start(way)}
								>
									{m.wsauth_way_set()}
								</Button>
							</Table.Cell>
						{/if}
					</Table.Row>
				{/each}
			</Table.Body>
		</Table.Root>
	{/if}
</Card>

<Dialog.Root bind:open>
	<Dialog.Content>
		<form bind:this={formEl} class="grid gap-4" onsubmit={save} novalidate>
			<Dialog.Header>
				<Dialog.Title>{editing ? name(editing) : m.wsauth_provider_add()}</Dialog.Title>
			</Dialog.Header>
			<FormError message={form.error} calm={form.calm} />
			{#if editing}
				<div class="flex items-center gap-3">
					<span id="way-enabled" class="flex-1 text-sm font-medium">{m.wsauth_way_on()}</span>
					<Switch
						checked={enabled}
						labelledby="way-enabled"
						disabled={enabled && on === 1 && editing.enabled}
						onchange={(next) => (enabled = next)}
					/>
				</div>
			{/if}
			{#if adding}
				<Field id="way-name" label={m.field_name()} error={form.fields.name}>
					{#snippet children(props)}
						<Input
							{...props}
							bind:value={providerName}
							maxlength={60}
							autocomplete="off"
							oninput={() => form.clear('name')}
						/>
					{/snippet}
				</Field>
				<Field id="way-issuer" label={m.enduser_issuer()} error={form.fields.issuer}>
					{#snippet children(props)}
						<Input
							{...props}
							bind:value={issuer}
							inputmode="url"
							placeholder="https://login.example.com"
							autocomplete="off"
							autocapitalize="none"
							spellcheck={false}
							class="font-mono text-[13px]"
							oninput={() => form.clear('issuer')}
						/>
					{/snippet}
				</Field>
			{/if}
			{#if !editing || editing.kind !== 'builtin'}
				<Field id="way-client-id" label={m.enduser_client_id()} error={form.fields.client_id}>
					{#snippet children(props)}
						<Input
							{...props}
							bind:value={clientId}
							maxlength={200}
							autocomplete="off"
							autocapitalize="none"
							spellcheck={false}
							class="font-mono text-[13px]"
							oninput={() => form.clear('client_id')}
						/>
					{/snippet}
				</Field>
				{#if apple}
					<div class="grid gap-4 sm:grid-cols-2">
						<Field id="way-team-id" label={m.wsauth_apple_team()} error={form.fields.team_id}>
							{#snippet children(props)}
								<Input
									{...props}
									bind:value={teamId}
									maxlength={20}
									autocomplete="off"
									autocapitalize="characters"
									spellcheck={false}
									class="font-mono text-[13px]"
									oninput={() => form.clear('team_id')}
								/>
							{/snippet}
						</Field>
						<Field id="way-key-id" label={m.wsauth_apple_key()} error={form.fields.key_id}>
							{#snippet children(props)}
								<Input
									{...props}
									bind:value={keyId}
									maxlength={20}
									autocomplete="off"
									autocapitalize="characters"
									spellcheck={false}
									class="font-mono text-[13px]"
									oninput={() => form.clear('key_id')}
								/>
							{/snippet}
						</Field>
					</div>
					<Field
						id="way-secret"
						label={m.wsauth_apple_private_key()}
						error={form.fields.client_secret}
					>
						{#snippet children(props)}
							<Textarea
								{...props}
								bind:value={secret}
								rows={4}
								placeholder={editing?.has_client_secret ? m.wsauth_secret_kept() : ''}
								autocomplete="off"
								spellcheck={false}
								class="font-mono text-[12.5px]"
								oninput={() => form.clear('client_secret')}
							/>
						{/snippet}
					</Field>
				{:else}
					<Field id="way-secret" label={m.wsauth_google_secret()} error={form.fields.client_secret}>
						{#snippet children(props)}
							<Input
								{...props}
								type="password"
								bind:value={secret}
								placeholder={editing?.has_client_secret ? m.wsauth_secret_kept() : ''}
								maxlength={500}
								autocomplete="new-password"
								class="font-mono text-[13px]"
								oninput={() => form.clear('client_secret')}
							/>
						{/snippet}
					</Field>
				{/if}
				{#if editing?.redirect_uri}
					<div class="grid gap-1.5">
						<span class="text-sm font-medium">{m.wsauth_redirect()}</span>
						<div class="flex items-center gap-1">
							<span class="min-w-0 flex-1 truncate font-mono text-[13px]">
								{editing.redirect_uri}
							</span>
							<CopyButton value={editing.redirect_uri} variant="ghost" size="icon-sm" />
						</div>
					</div>
				{/if}
				{#if editing}
					{@const way = editing}
					<!-- What native and other apps may do with this provider: closed until wanted. -->
					<details class="group border-t border-line pt-4" data-testid="way-apps">
						<summary
							class="flex cursor-pointer items-center gap-2 rounded-sm text-sm font-medium outline-none select-none focus-visible:ring-2 focus-visible:ring-ring"
						>
							{m.wsauth_apps()}
							<ChevronDownIcon
								class="size-4 text-gray-10 transition-transform group-open:rotate-180"
								aria-hidden="true"
							/>
						</summary>
						<div class="mt-4 grid gap-4">
							{#if takesIdTokens(way)}
								<ListField
									id="way-client-ids"
									label={m.wsauth_app_client_ids()}
									bind:items={clientIds}
									max={APP_LIMITS.client_ids}
									maxLength={APP_LIMITS.length}
									error={form.fields.extra_client_ids}
									onchange={() => form.clear('extra_client_ids')}
								/>
								<div class="flex items-center gap-3">
									<span id="way-no-nonce" class="flex-1 text-sm font-medium">
										{m.wsauth_app_without_nonce()}
									</span>
									<Switch
										checked={withoutNonce}
										labelledby="way-no-nonce"
										onchange={(next) => (withoutNonce = next)}
									/>
								</div>
							{/if}
							<ListField
								id="way-scopes"
								label={m.wsauth_app_scopes()}
								bind:items={scopes}
								max={APP_LIMITS.scopes}
								maxLength={APP_LIMITS.length}
								error={form.fields.app_scopes}
								onchange={() => form.clear('app_scopes')}
							/>
							<div class="grid gap-1">
								<div class="flex items-center gap-3">
									<span id="way-app-tokens" class="flex-1 text-sm font-medium">
										{m.wsauth_app_tokens()}
									</span>
									<Switch
										checked={appTokens}
										labelledby="way-app-tokens"
										describedby="way-app-tokens-what"
										onchange={(next) => (appTokens = next)}
									/>
								</div>
								<p id="way-app-tokens-what" class="text-[13px] text-gray-11">
									{m.wsauth_app_tokens_what({ name: name(way) })}
								</p>
							</div>
						</div>
					</details>
				{/if}
			{/if}
			<Dialog.Footer>
				{#if editing?.kind === 'custom'}
					<Button
						type="button"
						variant="ghost"
						class="mr-auto text-danger-text"
						onclick={() => {
							open = false;
							removeOpen = true;
						}}
					>
						{m.wsauth_provider_remove()}
					</Button>
				{/if}
				<Dialog.Close>
					{#snippet child({ props })}
						<Button variant="outline" {...props}>{m.action_cancel()}</Button>
					{/snippet}
				</Dialog.Close>
				<Button type="submit" disabled={form.pending}>
					{form.pending ? m.state_saving() : m.action_save()}
				</Button>
			</Dialog.Footer>
		</form>
	</Dialog.Content>
</Dialog.Root>

{#if editing?.kind === 'custom'}
	{@const way = editing}
	<ConfirmDialog
		bind:open={removeOpen}
		title={m.wsauth_provider_remove_title({ name: name(way) })}
		description={m.wsauth_provider_remove_body()}
		confirmLabel={m.wsauth_provider_remove()}
		onConfirm={async () => {
			await removeProvider(workspaceId, way.key);
			await settled();
			toast.success(m.wsauth_provider_removed());
		}}
	/>
{/if}
