<script lang="ts">
	import { describeError } from '#lib/api/errors.js';
	import { queryClient } from '#lib/api/query-client.js';
	import ConfirmDialog from '#lib/components/common/ConfirmDialog.svelte';
	import CopyButton from '#lib/components/common/CopyButton.svelte';
	import Field from '#lib/components/common/Field.svelte';
	import FormError from '#lib/components/common/FormError.svelte';
	import { FormController } from '#lib/components/common/form.svelte.js';
	import QueryError from '#lib/components/common/QueryError.svelte';
	import SecretValue from '#lib/components/common/SecretValue.svelte';
	import Switch from '#lib/components/common/Switch.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { Skeleton } from '#lib/components/ui/skeleton/index.js';
	import { useShell } from '#lib/features/shell/context.svelte.js';
	import { m } from '#lib/paraglide/messages.js';
	import { to } from '#lib/routes.js';
	import ArrowRightIcon from '@lucide/svelte/icons/arrow-right';
	import ExternalLinkIcon from '@lucide/svelte/icons/external-link';
	import { createQuery } from '@tanstack/svelte-query';
	import { toast } from 'svelte-sonner';
	import {
		authKeys,
		projectAuthQuery,
		rotateSecretKey,
		SIGN_IN_METHODS,
		updateProjectAuth,
		type ProjectAuth,
		type ProjectAuthUpdate,
		type SignInMethod
	} from './api';
	import { HEX_COLOUR, METHOD } from './labels';
	import LoginPreview from './LoginPreview.svelte';
	import UriList from './UriList.svelte';

	/**
	 * What this project adds to the workspace's sign-in: which of the workspace's ways it shows,
	 * what the page looks like, and where sign-in may send people back to.
	 */
	let { projectId }: { projectId: string } = $props();

	const shell = useShell();
	const mayEdit = $derived(shell.can('developer'));
	const admin = $derived(shell.can('admin'));
	const settings = createQuery(() => projectAuthQuery(projectId));
	const store = (next: ProjectAuth) => queryClient.setQueryData(authKeys.settings(projectId), next);
	const change = async (update: ProjectAuthUpdate) =>
		store(await updateProjectAuth(projectId, update));

	// --- ways to sign in: the workspace decides what exists, a project may turn some off
	let switching = $state<SignInMethod>();
	const shown = $derived(SIGN_IN_METHODS.filter((method) => settings.data?.methods[method]).length);
	const offForWorkspace = (data: ProjectAuth, method: SignInMethod) =>
		!data.methods[method] && !data.disabled_methods.includes(method);
	async function toggle(method: SignInMethod, on: boolean) {
		const off = (settings.data?.disabled_methods ?? []).filter((other) => other !== method);
		if (!on) off.push(method);
		switching = method;
		try {
			await change({ disabled_methods: off });
		} catch (error) {
			toast.error(describeError(error));
		} finally {
			switching = undefined;
		}
	}

	// --- branding: edited as a draft (the preview follows), saved together
	const TEXT = ['app_name', 'accent', 'terms_url', 'privacy_url'] as const;
	type Draft = Record<(typeof TEXT)[number], string>;
	const blank: Draft = { app_name: '', accent: '', terms_url: '', privacy_url: '' };
	let draft = $state<Draft>({ ...blank });
	let saved = $state<Draft>({ ...blank });
	$effect(() => {
		const server = settings.data?.branding;
		if (!server) return;
		const next: Draft = {
			app_name: server.app_name,
			accent: server.accent,
			terms_url: server.terms_url ?? '',
			privacy_url: server.privacy_url ?? ''
		};
		if (TEXT.every((key) => next[key] === saved[key])) return;
		// Keep what is being typed; follow the server otherwise.
		for (const key of TEXT) if (draft[key] === saved[key]) draft[key] = next[key];
		saved = next;
	});
	const dirty = $derived(TEXT.some((key) => draft[key].trim() !== saved[key]));
	let brandingEl = $state<HTMLFormElement | null>(null);
	const branding = new FormController(() => brandingEl);
	const httpsUrl = (value: string) => {
		try {
			return new URL(value).protocol === 'https:';
		} catch {
			return false;
		}
	};

	async function saveBranding(event: SubmitEvent) {
		event.preventDefault();
		const name = draft.app_name.trim();
		const terms = draft.terms_url.trim();
		const privacy = draft.privacy_url.trim();
		const errors: Record<string, string> = {};
		if (!name) errors.app_name = m.field_required();
		if (!HEX_COLOUR.test(draft.accent)) errors.accent = m.enduser_accent_invalid();
		if (terms && !httpsUrl(terms)) errors.terms_url = m.enduser_url_https();
		if (privacy && !httpsUrl(privacy)) errors.privacy_url = m.enduser_url_https();
		if (!branding.setFields(errors)) return;
		await branding.run(async () => {
			await change({
				branding: {
					app_name: name,
					accent: draft.accent,
					terms_url: terms || null,
					privacy_url: privacy || null
				}
			});
			toast.success(m.enduser_saved());
		});
	}

	// --- the backend's secret key belongs to an environment; a new one is shown once
	const env = $derived(shell.environment);
	let rotateOpen = $state(false);
	let secret = $state<string>();
	let secretOpen = $state(false);
	async function rotate() {
		if (!env) return;
		secret = (await rotateSecretKey(env.id)).secret_key;
		secretOpen = true;
	}
	$effect(() => {
		// Gone from memory once the dialog closes.
		if (!secretOpen) secret = undefined;
	});
</script>

{#if settings.isPending}
	<div class="grid gap-4" aria-busy="true">
		<Skeleton class="h-16 rounded-xl" />
		<Skeleton class="h-44 rounded-xl" />
		<Skeleton class="h-40 rounded-xl" />
	</div>
{:else if settings.isError}
	<QueryError error={settings.error} retry={() => settings.refetch()} />
{:else}
	{@const data = settings.data}
	<div class="grid grid-cols-[minmax(0,1fr)] items-start gap-6 lg:grid-cols-[minmax(0,1fr)_19rem]">
		<div class="grid grid-cols-[minmax(0,1fr)] gap-5">
			{#if data.login_url}
				{@const url = data.login_url}
				<section class="card px-4 py-3.5" aria-labelledby="signin-page-heading">
					<h2 id="signin-page-heading" class="text-[13px] font-medium text-gray-11">
						{m.enduser_signin_page()}
					</h2>
					<div class="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1.5">
						<span class="w-full min-w-0 truncate font-mono text-[13px] sm:w-auto sm:flex-1">
							{url}
						</span>
						<CopyButton value={url} />
						<!-- The address comes from the API: it becomes a link only when it is plain https. -->
						{#if url.startsWith('https://')}
							<Button variant="outline" size="sm" href={url} target="_blank" rel="noreferrer">
								<ExternalLinkIcon aria-hidden="true" />
								{m.enduser_open_page()}
							</Button>
						{/if}
					</div>
				</section>
			{/if}

			<section class="card" aria-labelledby="methods-heading">
				<h2 id="methods-heading" class="px-4 pt-3.5 pb-2 text-base font-semibold">
					{m.enduser_methods()}
				</h2>
				<ul class="divide-y divide-line">
					{#each SIGN_IN_METHODS as method (method)}
						{@const on = data.methods[method]}
						{@const last = on && shown === 1}
						<li class="flex min-h-12 items-center gap-3 px-4 py-3">
							<span id="method-{method}" class="flex-1 font-medium">{METHOD[method]()}</span>
							{#if offForWorkspace(data, method)}
								<span class="text-[13px] text-gray-11">{m.enduser_method_off_workspace()}</span>
							{:else}
								<Switch
									checked={on}
									labelledby="method-{method}"
									describedby={last ? 'method-last' : undefined}
									disabled={!mayEdit || last || switching !== undefined}
									onchange={(next) => toggle(method, next)}
								/>
							{/if}
						</li>
					{/each}
				</ul>
				<div
					class="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-line px-4 py-2.5 text-[13px] text-gray-11"
				>
					{#if mayEdit && shown === 1}
						<p id="method-last" class="flex-1">{m.enduser_method_last()}</p>
					{/if}
					<a
						href={to.workspaceAuth(shell.workspace?.slug ?? '')}
						class="ml-auto inline-flex items-center gap-1 rounded font-medium text-accent-text underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
					>
						{m.enduser_workspace_settings()}
						<ArrowRightIcon class="size-3.5" aria-hidden="true" />
					</a>
				</div>
			</section>

			<section class="card px-4 py-3.5" aria-labelledby="branding-heading">
				<h2 id="branding-heading" class="mb-3 text-base font-semibold">{m.enduser_branding()}</h2>
				<form bind:this={brandingEl} onsubmit={saveBranding} novalidate class="grid gap-4">
					<FormError message={branding.error} />
					<div class="grid gap-4 sm:grid-cols-[minmax(0,1fr)_11rem]">
						<Field id="app-name" label={m.enduser_app_name()} error={branding.fields.app_name}>
							{#snippet children(props)}
								<Input
									{...props}
									bind:value={draft.app_name}
									maxlength={60}
									readonly={!mayEdit}
									autocomplete="off"
									oninput={() => branding.clear('app_name')}
								/>
							{/snippet}
						</Field>
						<Field id="accent" label={m.enduser_accent()} error={branding.fields.accent}>
							{#snippet children(props)}
								<div class="flex items-center gap-2">
									<input
										type="color"
										value={HEX_COLOUR.test(draft.accent) ? draft.accent : '#000000'}
										aria-label={m.enduser_accent_pick()}
										disabled={!mayEdit}
										class="size-8 shrink-0 cursor-pointer rounded-lg border border-input bg-card p-0.5 outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed"
										oninput={(event) => {
											draft.accent = event.currentTarget.value;
											branding.clear('accent');
										}}
									/>
									<Input
										{...props}
										bind:value={draft.accent}
										maxlength={7}
										readonly={!mayEdit}
										autocomplete="off"
										spellcheck={false}
										class="font-mono text-[13px]"
										oninput={() => branding.clear('accent')}
									/>
								</div>
							{/snippet}
						</Field>
					</div>
					<div class="grid gap-4 sm:grid-cols-2">
						{#each [{ key: 'terms_url', label: m.enduser_terms_url() }, { key: 'privacy_url', label: m.enduser_privacy_url() }] as const as link (link.key)}
							<Field id="branding-{link.key}" label={link.label} error={branding.fields[link.key]}>
								{#snippet children(props)}
									<Input
										{...props}
										bind:value={draft[link.key]}
										maxlength={500}
										readonly={!mayEdit}
										inputmode="url"
										autocomplete="off"
										autocapitalize="none"
										spellcheck={false}
										oninput={() => branding.clear(link.key)}
									/>
								{/snippet}
							</Field>
						{/each}
					</div>
					{#if mayEdit}
						<div>
							<Button type="submit" disabled={!dirty || branding.pending}>
								{branding.pending ? m.state_saving() : m.action_save()}
							</Button>
						</div>
					{/if}
				</form>
			</section>

			<section class="card" aria-labelledby="app-heading">
				<h2 id="app-heading" class="px-4 pt-3.5 pb-2 text-base font-semibold">
					{m.enduser_app()}
				</h2>
				<dl class="divide-y divide-line">
					{#each [{ label: m.enduser_issuer(), value: data.oidc.issuer }, { label: m.enduser_client_id(), value: data.oidc.client_id }] as row (row.label)}
						{#if row.value}
							<div class="flex items-center gap-3 px-4 py-2">
								<dt class="w-24 shrink-0 text-[13px] text-gray-11">{row.label}</dt>
								<dd class="flex min-w-0 flex-1 items-center gap-3">
									<span class="min-w-0 flex-1 truncate font-mono text-[13px]">{row.value}</span>
									<CopyButton
										value={row.value}
										label="{m.action_copy()}: {row.label}"
										variant="ghost"
										size="icon-sm"
									/>
								</dd>
							</div>
						{/if}
					{/each}
					{#if env}
						<div class="flex items-center gap-3 px-4 py-2">
							<dt class="w-24 shrink-0 text-[13px] text-gray-11">{m.enduser_secret_key()}</dt>
							<dd class="flex min-w-0 flex-1 items-center gap-3 text-[13px] text-gray-11">
								<span class="min-w-0 flex-1 truncate">
									{m.enduser_secret_key_env({ env: env.name })}
								</span>
								{#if admin}
									<Button variant="outline" size="sm" onclick={() => (rotateOpen = true)}>
										{m.enduser_secret_rotate()}
									</Button>
								{/if}
							</dd>
						</div>
					{/if}
				</dl>
				<div class="grid gap-5 border-t border-line px-4 py-3.5">
					<UriList
						id="redirects"
						label={m.enduser_redirects()}
						urls={data.oidc.redirect_uris}
						fixed={data.oidc.automatic_redirect_uris}
						editable={mayEdit}
						newLabel={m.enduser_redirect_new()}
						placeholder="https://app.example.com/auth/callback"
						empty={m.enduser_redirect_empty()}
						onchange={(next) => change({ redirect_uris: next })}
					/>
					<UriList
						id="logout"
						label={m.enduser_logout_urls()}
						urls={data.oidc.post_logout_redirect_uris}
						editable={mayEdit}
						newLabel={m.enduser_logout_new()}
						placeholder="https://app.example.com/"
						onchange={(next) => change({ post_logout_redirect_uris: next })}
					/>
				</div>
			</section>
		</div>

		<div class="lg:sticky lg:top-6">
			<LoginPreview appName={draft.app_name} accent={draft.accent} methods={data.methods} />
		</div>
	</div>
{/if}

{#if env}
	<ConfirmDialog
		bind:open={rotateOpen}
		tone="default"
		title={m.enduser_secret_rotate_title({ env: env.name })}
		description={m.enduser_secret_rotate_body()}
		confirmLabel={m.enduser_secret_rotate()}
		onConfirm={rotate}
	/>
{/if}
<Dialog.Root bind:open={secretOpen}>
	<Dialog.Content class="sm:max-w-md">
		<Dialog.Header>
			<Dialog.Title>{m.enduser_secret_new()}</Dialog.Title>
			<Dialog.Description>{m.enduser_secret_once()}</Dialog.Description>
		</Dialog.Header>
		{#if secret}<SecretValue value={secret} label={m.enduser_secret_new()} />{/if}
		<Dialog.Footer>
			<Button onclick={() => (secretOpen = false)}>{m.action_done()}</Button>
		</Dialog.Footer>
	</Dialog.Content>
</Dialog.Root>
