<script lang="ts">
	import { keys } from '#lib/api/keys.js';
	import { queryClient } from '#lib/api/query-client.js';
	import Card from '#lib/components/common/Card.svelte';
	import Field from '#lib/components/common/Field.svelte';
	import FormError from '#lib/components/common/FormError.svelte';
	import PasswordInput from '#lib/components/common/PasswordInput.svelte';
	import { FormController } from '#lib/components/common/form.svelte.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Checkbox } from '#lib/components/ui/checkbox/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { Textarea } from '#lib/components/ui/textarea/index.js';
	import { m } from '#lib/paraglide/messages.js';
	import { cn } from '#lib/utils.js';
	import { importKeys, startImport, type Import } from './api';
	import { CA_MAX, DATABASE_URL_MAX, checkStart, startBody } from './form';

	/**
	 * Start an import. The connection string and the token are typed into password fields, sent
	 * once in the request body and dropped as soon as the server took them; they are never shown
	 * again, never put in a URL, a query key or a log line.
	 */
	let { projectId, onstarted }: { projectId: string; onstarted: (item: Import) => void } = $props();

	let supabase = $state(true);
	let vercel = $state(false);
	let databaseUrl = $state('');
	let caCertificate = $state('');
	let showCa = $state(false);
	let token = $state('');
	let vercelProject = $state('');
	let teamId = $state('');
	let requestCutover = $state(false);
	let formEl = $state<HTMLFormElement | null>(null);
	const form = new FormController(() => formEl);
	const CHOICE = 'flex cursor-pointer items-start gap-3 rounded-lg border border-line px-3.5 py-3';
	const CHOSEN = 'border-foreground';

	function forgetSecrets() {
		databaseUrl = '';
		caCertificate = '';
		token = '';
	}

	async function submit(event: SubmitEvent) {
		event.preventDefault();
		const input = {
			supabase,
			databaseUrl,
			caCertificate,
			vercel,
			token,
			project: vercelProject,
			teamId,
			requestCutover
		};
		if (!form.setFields(checkStart(input))) return;
		await form.run(async () => {
			const created = await startImport(projectId, startBody(input));
			// The server has them now; this page has no more use for them.
			forgetSecrets();
			queryClient.setQueryData(importKeys.detail(created.id), created);
			void queryClient.invalidateQueries({ queryKey: importKeys.list(projectId) });
			// It made a preview environment: the switcher and the links name it.
			void queryClient.invalidateQueries({ queryKey: keys.environments(projectId) });
			onstarted(created);
		});
	}
</script>

<Card title={m.import_start_title()}>
	<form
		bind:this={formEl}
		onsubmit={submit}
		novalidate
		class="grid gap-6"
		aria-label={m.import_start_title()}
	>
		<FormError message={form.error} calm={form.calm} />

		<fieldset
			class="grid gap-3"
			aria-describedby={form.fields.sources ? 'import-sources-error' : undefined}
		>
			<legend class="mb-2 text-sm font-medium">{m.import_sources()}</legend>
			<div class="grid gap-3 sm:grid-cols-2">
				<label class={cn(CHOICE, supabase && CHOSEN)}>
					<Checkbox
						class="mt-0.5"
						checked={supabase}
						onCheckedChange={(next) => {
							supabase = next;
							form.clear('sources');
						}}
					/>
					<span class="grid gap-0.5">
						<span class="text-sm font-medium">Supabase</span>
						<span class="text-[13px] text-gray-11">{m.import_source_supabase_note()}</span>
					</span>
				</label>
				<label class={cn(CHOICE, vercel && CHOSEN)}>
					<Checkbox
						class="mt-0.5"
						checked={vercel}
						onCheckedChange={(next) => {
							vercel = next;
							form.clear('sources');
						}}
					/>
					<span class="grid gap-0.5">
						<span class="text-sm font-medium">Vercel</span>
						<span class="text-[13px] text-gray-11">{m.import_source_vercel_note()}</span>
					</span>
				</label>
			</div>
			{#if form.fields.sources}
				<p id="import-sources-error" class="text-sm text-danger-text" role="alert">
					{form.fields.sources}
				</p>
			{/if}
		</fieldset>

		{#if supabase}
			<fieldset class="grid gap-4">
				<legend class="mb-2 text-sm font-medium">Supabase</legend>
				<Field
					id="import-database-url"
					label={m.import_database_url()}
					hint={m.import_database_url_hint()}
					error={form.fields['supabase.database_url']}
				>
					{#snippet children(props)}
						<PasswordInput
							{...props}
							bind:value={databaseUrl}
							maxlength={DATABASE_URL_MAX}
							autocomplete="new-password"
							placeholder="postgresql://postgres:…@db.….supabase.co:5432/postgres?sslmode=require"
							class="font-mono text-[13px]"
							oninput={() => form.clear('supabase.database_url')}
						/>
					{/snippet}
				</Field>
				{#if showCa}
					<Field
						id="import-ca"
						label={m.import_ca()}
						hint={m.import_ca_hint()}
						error={form.fields['supabase.ca_certificate']}
					>
						{#snippet children(props)}
							<Textarea
								{...props}
								bind:value={caCertificate}
								maxlength={CA_MAX}
								rows={4}
								spellcheck={false}
								autocomplete="off"
								placeholder="-----BEGIN CERTIFICATE-----"
								class="font-mono text-[12.5px]"
								oninput={() => form.clear('supabase.ca_certificate')}
							/>
						{/snippet}
					</Field>
				{:else}
					<div>
						<Button
							type="button"
							variant="link"
							class="h-auto px-0"
							onclick={() => (showCa = true)}
						>
							{m.import_ca_add()}
						</Button>
					</div>
				{/if}
			</fieldset>
		{/if}

		{#if vercel}
			<fieldset class="grid gap-4">
				<legend class="mb-2 text-sm font-medium">Vercel</legend>
				<Field
					id="import-vercel-token"
					label={m.import_vercel_token()}
					hint={m.import_vercel_token_hint()}
					error={form.fields['vercel.token']}
				>
					{#snippet children(props)}
						<PasswordInput
							{...props}
							bind:value={token}
							maxlength={256}
							autocomplete="new-password"
							class="font-mono text-[13px]"
							oninput={() => form.clear('vercel.token')}
						/>
					{/snippet}
				</Field>
				<div class="grid gap-4 sm:grid-cols-2">
					<Field
						id="import-vercel-project"
						label={m.import_vercel_project()}
						hint={m.import_vercel_project_hint()}
						error={form.fields['vercel.project']}
					>
						{#snippet children(props)}
							<Input
								{...props}
								bind:value={vercelProject}
								maxlength={100}
								autocomplete="off"
								autocapitalize="none"
								spellcheck={false}
								class="font-mono text-[13px]"
								oninput={() => form.clear('vercel.project')}
							/>
						{/snippet}
					</Field>
					<Field
						id="import-vercel-team"
						label={m.import_vercel_team()}
						hint={m.import_vercel_team_hint()}
						error={form.fields['vercel.team_id']}
					>
						{#snippet children(props)}
							<Input
								{...props}
								bind:value={teamId}
								maxlength={100}
								autocomplete="off"
								autocapitalize="none"
								spellcheck={false}
								placeholder="team_…"
								class="font-mono text-[13px]"
								oninput={() => form.clear('vercel.team_id')}
							/>
						{/snippet}
					</Field>
				</div>
			</fieldset>
		{/if}

		<label class="flex cursor-pointer items-start gap-3 text-sm">
			<Checkbox class="mt-0.5" bind:checked={requestCutover} />
			<span class="grid gap-0.5">
				<span class="font-medium">{m.import_request_cutover()}</span>
				<span class="text-[13px] text-gray-11">{m.import_request_cutover_hint()}</span>
			</span>
		</label>

		<div class="grid max-w-prose gap-2 text-[13px] text-gray-11">
			<p class="font-medium text-foreground">{m.import_what_happens()}</p>
			<ul class="grid gap-1">
				<li>{m.import_what_preview()}</li>
				<li>{m.import_what_production()}</li>
				{#if supabase}<li>{m.import_what_supabase_secret()}</li>{/if}
				{#if vercel}<li>{m.import_what_vercel_secret()}</li>{/if}
			</ul>
		</div>

		<div>
			<Button type="submit" disabled={form.pending}>
				{form.pending ? m.import_starting() : m.import_start()}
			</Button>
		</div>
	</form>
</Card>
