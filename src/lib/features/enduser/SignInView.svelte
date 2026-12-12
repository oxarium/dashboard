<script lang="ts">
	import { describeError } from '#lib/api/errors.js';
	import { queryClient } from '#lib/api/query-client.js';
	import ConfirmDialog from '#lib/components/common/ConfirmDialog.svelte';
	import CopyButton from '#lib/components/common/CopyButton.svelte';
	import Field from '#lib/components/common/Field.svelte';
	import FormError from '#lib/components/common/FormError.svelte';
	import { FormController } from '#lib/components/common/form.svelte.js';
	import QueryError from '#lib/components/common/QueryError.svelte';
	import Switch from '#lib/components/common/Switch.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { Skeleton } from '#lib/components/ui/skeleton/index.js';
	import { useShell } from '#lib/features/shell/context.svelte.js';
	import { m } from '#lib/paraglide/messages.js';
	import ExternalLinkIcon from '@lucide/svelte/icons/external-link';
	import XIcon from '@lucide/svelte/icons/x';
	import { createQuery } from '@tanstack/svelte-query';
	import { toast } from 'svelte-sonner';
	import {
		authKeys,
		authSettingsQuery,
		SIGN_IN_METHODS,
		updateAuthSettings,
		type AuthSettings,
		type SignInMethod
	} from './api';
	import { HEX_COLOUR, METHOD, validRedirect } from './labels';
	import LoginPreview from './LoginPreview.svelte';

	/** How people sign in to this project's app, and what the sign-in page looks like. */
	let { projectId }: { projectId: string } = $props();

	const shell = useShell();
	const admin = $derived(shell.can('admin'));
	const settings = createQuery(() => authSettingsQuery(projectId));
	const store = (next: AuthSettings) =>
		queryClient.setQueryData(authKeys.settings(projectId), next);

	// --- ways to sign in: each switch applies at once
	let switching = $state<SignInMethod>();
	const enabled = $derived(
		SIGN_IN_METHODS.filter((method) => settings.data?.methods[method]).length
	);
	async function toggle(method: SignInMethod, on: boolean) {
		switching = method;
		try {
			store(await updateAuthSettings(projectId, { methods: { [method]: on } }));
		} catch (error) {
			toast.error(describeError(error));
		} finally {
			switching = undefined;
		}
	}

	// --- branding: edited as a draft (the preview follows), saved together
	let appName = $state('');
	let accent = $state('');
	let saved = $state({ app_name: '', accent: '' });
	$effect(() => {
		const server = settings.data?.branding;
		if (!server) return;
		if (server.app_name === saved.app_name && server.accent === saved.accent) return;
		// Keep what is being typed; follow the server otherwise.
		if (appName === saved.app_name) appName = server.app_name;
		if (accent === saved.accent) accent = server.accent;
		saved = { app_name: server.app_name, accent: server.accent };
	});
	const dirty = $derived(
		appName.trim() !== saved.app_name || accent.toLowerCase() !== saved.accent
	);
	let brandingEl = $state<HTMLFormElement | null>(null);
	const branding = new FormController(() => brandingEl);

	async function saveBranding(event: SubmitEvent) {
		event.preventDefault();
		const name = appName.trim();
		const errors: Record<string, string> = {};
		if (!name) errors.app_name = m.field_required();
		if (!HEX_COLOUR.test(accent)) errors.accent = m.enduser_accent_invalid();
		if (!branding.setFields(errors)) return;
		await branding.run(async () => {
			store(await updateAuthSettings(projectId, { branding: { app_name: name, accent } }));
			toast.success(m.enduser_saved());
		});
	}

	// --- where sign-in may return to
	let redirect = $state('');
	let redirectEl = $state<HTMLFormElement | null>(null);
	const redirects = new FormController(() => redirectEl);
	let removing = $state<string>();
	let removeOpen = $state(false);

	async function addRedirect(event: SubmitEvent) {
		event.preventDefault();
		const current = settings.data?.oidc.redirect_uris ?? [];
		const url = redirect.trim();
		const errors: Record<string, string> = {};
		if (!url) errors.redirect_uris = m.field_required();
		else if (!validRedirect(url)) errors.redirect_uris = m.enduser_redirect_invalid();
		else if (current.includes(url)) errors.redirect_uris = m.enduser_redirect_duplicate();
		if (!redirects.setFields(errors)) return;
		await redirects.run(async () => {
			store(await updateAuthSettings(projectId, { redirect_uris: [...current, url] }));
			redirect = '';
		});
	}
	async function removeRedirect(url: string) {
		const current = settings.data?.oidc.redirect_uris ?? [];
		store(await updateAuthSettings(projectId, { redirect_uris: current.filter((u) => u !== url) }));
	}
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
			<section class="card px-4 py-3.5" aria-labelledby="signin-page-heading">
				<h2 id="signin-page-heading" class="text-[13px] font-medium text-gray-11">
					{m.enduser_signin_page()}
				</h2>
				<div class="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1.5">
					<span class="w-full min-w-0 truncate font-mono text-[13px] sm:w-auto sm:flex-1">
						{data.login_url}
					</span>
					<CopyButton value={data.login_url} />
					<!-- The address comes from the API: it becomes a link only when it is plain https. -->
					{#if data.login_url.startsWith('https://')}
						<Button
							variant="outline"
							size="sm"
							href={data.login_url}
							target="_blank"
							rel="noreferrer"
						>
							<ExternalLinkIcon aria-hidden="true" />
							{m.enduser_open_page()}
						</Button>
					{/if}
				</div>
			</section>

			<section class="card" aria-labelledby="methods-heading">
				<h2 id="methods-heading" class="px-4 pt-3.5 pb-2 text-base font-semibold">
					{m.enduser_methods()}
				</h2>
				<ul class="divide-y divide-line">
					{#each SIGN_IN_METHODS as method (method)}
						{@const on = data.methods[method]}
						{@const last = on && enabled === 1}
						<li class="flex items-center gap-3 px-4 py-3">
							<span id="method-{method}" class="flex-1 font-medium">{METHOD[method]()}</span>
							<Switch
								checked={on}
								labelledby="method-{method}"
								describedby={last ? 'method-last' : undefined}
								disabled={!admin || last || switching !== undefined}
								onchange={(next) => toggle(method, next)}
							/>
						</li>
					{/each}
				</ul>
				{#if admin && enabled === 1}
					<p id="method-last" class="border-t border-line px-4 py-2.5 text-[13px] text-gray-11">
						{m.enduser_method_last()}
					</p>
				{/if}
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
									bind:value={appName}
									maxlength={64}
									readonly={!admin}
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
										value={HEX_COLOUR.test(accent) ? accent : '#000000'}
										aria-label={m.enduser_accent_pick()}
										disabled={!admin}
										class="size-8 shrink-0 cursor-pointer rounded-lg border border-input bg-card p-0.5 outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed"
										oninput={(event) => {
											accent = event.currentTarget.value;
											branding.clear('accent');
										}}
									/>
									<Input
										{...props}
										bind:value={accent}
										maxlength={7}
										readonly={!admin}
										autocomplete="off"
										spellcheck={false}
										class="font-mono text-[13px]"
										oninput={() => branding.clear('accent')}
									/>
								</div>
							{/snippet}
						</Field>
					</div>
					{#if admin}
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
						<div class="flex items-center gap-3 px-4 py-2">
							<dt class="w-24 shrink-0 text-[13px] text-gray-11">{row.label}</dt>
							<dd class="min-w-0 flex-1 truncate font-mono text-[13px]">{row.value}</dd>
							<CopyButton
								value={row.value}
								label="{m.action_copy()}: {row.label}"
								variant="ghost"
								size="icon-sm"
							/>
						</div>
					{/each}
				</dl>
				<div class="border-t border-line px-4 py-3.5">
					<h3 class="mb-2 text-[13px] font-medium">{m.enduser_redirects()}</h3>
					{#if data.oidc.redirect_uris.length === 0}
						<p class="mb-3 text-sm text-warning-text">{m.enduser_redirect_empty()}</p>
					{:else}
						<ul class="mb-3 grid gap-1.5" aria-label={m.enduser_redirects()}>
							{#each data.oidc.redirect_uris as url (url)}
								<li class="flex items-center gap-1 rounded-lg well py-1 pr-1 pl-3">
									<span class="min-w-0 flex-1 truncate font-mono text-[13px]">{url}</span>
									{#if admin}
										<Button
											variant="ghost"
											size="icon-sm"
											aria-label={m.enduser_redirect_remove({ url })}
											onclick={() => {
												removing = url;
												removeOpen = true;
											}}
										>
											<XIcon aria-hidden="true" />
										</Button>
									{/if}
								</li>
							{/each}
						</ul>
					{/if}
					{#if admin}
						<form bind:this={redirectEl} onsubmit={addRedirect} novalidate class="grid gap-1.5">
							<div class="flex gap-2">
								<Input
									bind:value={redirect}
									aria-label={m.enduser_redirect_new()}
									aria-invalid={redirects.fields.redirect_uris ? true : undefined}
									aria-describedby={redirects.fields.redirect_uris ? 'redirect-error' : undefined}
									placeholder="https://app.example.com/auth/callback"
									inputmode="url"
									autocomplete="off"
									autocapitalize="none"
									spellcheck={false}
									maxlength={2000}
									class="font-mono text-[13px]"
									oninput={() => redirects.clear('redirect_uris')}
								/>
								<Button type="submit" variant="outline" disabled={redirects.pending}>
									{m.enduser_redirect_add()}
								</Button>
							</div>
							{#if redirects.fields.redirect_uris ?? redirects.error}
								<p id="redirect-error" class="text-sm text-danger-text" role="alert">
									{redirects.fields.redirect_uris ?? redirects.error}
								</p>
							{/if}
						</form>
					{/if}
				</div>
			</section>
		</div>

		<div class="lg:sticky lg:top-6">
			<LoginPreview {appName} {accent} methods={data.methods} />
		</div>
	</div>
{/if}

{#if removing}
	{@const url = removing}
	<ConfirmDialog
		bind:open={removeOpen}
		title={m.enduser_redirect_remove_title({ url })}
		description={m.enduser_redirect_remove_body()}
		confirmLabel={m.action_remove()}
		onConfirm={() => removeRedirect(url)}
	/>
{/if}
