<script lang="ts">
	import { keys } from '#lib/api/keys.js';
	import { queryClient } from '#lib/api/query-client.js';
	import type { ApiTokenCreated, Project, Role, TokenScope } from '#lib/api/types.js';
	import { TOKEN_SCOPES } from '#lib/api/types.js';
	import Field from '#lib/components/common/Field.svelte';
	import FieldError from '#lib/components/common/FieldError.svelte';
	import FormError from '#lib/components/common/FormError.svelte';
	import SecretValue from '#lib/components/common/SecretValue.svelte';
	import { FormController } from '#lib/components/common/form.svelte.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Checkbox } from '#lib/components/ui/checkbox/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import * as Select from '#lib/components/ui/select/index.js';
	import * as Sheet from '#lib/components/ui/sheet/index.js';
	import { onClientReset } from '#lib/features/auth/session.js';
	import { m } from '#lib/paraglide/messages.js';
	import { onDestroy } from 'svelte';
	import { createToken } from './api';
	import {
		DEFAULT_SCOPES,
		EXPIRY_OPTIONS,
		SCOPE_LABEL,
		scopeAllowed,
		scopeBlocker,
		type Expiry
	} from './scopes';

	let {
		open = $bindable(false),
		workspaceId,
		projects,
		role
	}: {
		open?: boolean;
		workspaceId: string;
		projects: Project[];
		role: Role | undefined;
	} = $props();

	let name = $state('');
	let scopes = $state<TokenScope[]>([...DEFAULT_SCOPES]);
	let projectId = $state<string>('');
	let expiry = $state<Expiry>(90);
	/** The secret is shown once and dropped from memory when the sheet closes. */
	let created = $state<ApiTokenCreated | null>(null);
	let formEl = $state<HTMLFormElement | null>(null);
	const form = new FormController(() => formEl);

	function reset() {
		created = null;
		name = '';
		scopes = [...DEFAULT_SCOPES];
		projectId = '';
		expiry = 90;
	}
	$effect(() => {
		if (!open) reset();
	});
	onDestroy(reset);
	onDestroy(onClientReset(reset));

	const expiryLabel = (days: Expiry) =>
		days === 0 ? m.tokens_expiry_never() : m.tokens_expiry_days({ days });
	const projectLabel = $derived(
		projects.find((p) => p.id === projectId)?.name ?? m.tokens_all_projects()
	);

	function toggle(scope: TokenScope, checked: boolean) {
		scopes = checked ? [...new Set([...scopes, scope])] : scopes.filter((s) => s !== scope);
		form.clear('scopes');
	}

	async function submit(event: SubmitEvent) {
		event.preventDefault();
		const errors: Record<string, string> = {};
		if (!name.trim()) errors.name = m.field_required();
		if (scopes.length === 0) errors.scopes = m.tokens_scopes_required();
		if (!form.setFields(errors)) return;
		await form.run(async () => {
			created = await createToken(workspaceId, {
				name: name.trim(),
				scopes: TOKEN_SCOPES.filter((s) => scopes.includes(s) && scopeAllowed(role, s)),
				project_id: projectId || null,
				expires_in_days: expiry === 0 ? null : expiry
			});
			void queryClient.invalidateQueries({ queryKey: keys.tokens(workspaceId) });
			void queryClient.invalidateQueries({ queryKey: keys.summary(workspaceId) });
		});
	}
</script>

<Sheet.Root bind:open>
	<Sheet.Content side="right" class="w-full gap-0 sm:max-w-md">
		{#if created}
			<div class="flex h-full flex-col">
				<Sheet.Header class="border-b px-5 py-4">
					<Sheet.Title class="text-base">{m.tokens_created_title()}</Sheet.Title>
					<Sheet.Description>{created.name}</Sheet.Description>
				</Sheet.Header>
				<div class="grid content-start gap-3 px-5 py-4">
					<SecretValue value={created.token} label={m.tokens_secret_label()} />
					<p class="text-sm text-warning-text">{m.secret_shown_once()}</p>
				</div>
				<Sheet.Footer class="mt-auto flex-row justify-end border-t px-5 py-3">
					<Sheet.Close>
						{#snippet child({ props })}
							<Button {...props}>{m.action_done()}</Button>
						{/snippet}
					</Sheet.Close>
				</Sheet.Footer>
			</div>
		{:else}
			<form bind:this={formEl} class="flex h-full flex-col" onsubmit={submit} novalidate>
				<Sheet.Header class="border-b px-5 py-4">
					<Sheet.Title class="text-base">{m.tokens_create()}</Sheet.Title>
				</Sheet.Header>
				<div class="grid flex-1 content-start gap-5 overflow-y-auto px-5 py-4">
					<FormError message={form.error} />
					<Field id="token-name" label={m.field_name()} error={form.fields.name}>
						{#snippet children(props)}
							<Input
								{...props}
								bind:value={name}
								maxlength={64}
								autocomplete="off"
								placeholder="Claude Code"
								oninput={() => form.clear('name')}
							/>
						{/snippet}
					</Field>
					<fieldset
						class="grid gap-2"
						aria-describedby={form.fields.scopes ? 'token-scopes-error' : undefined}
					>
						<legend class="mb-2 text-sm font-medium">{m.tokens_scopes()}</legend>
						{#each TOKEN_SCOPES as scope (scope)}
							{@const blocker = scopeBlocker(role, scope)}
							<label
								class="flex items-start gap-2.5 rounded-lg px-1 py-1 hover:bg-gray-2"
								data-tooltip={blocker ?? undefined}
							>
								<Checkbox
									checked={!blocker && scopes.includes(scope)}
									disabled={blocker !== null}
									onCheckedChange={(checked) => toggle(scope, checked)}
									aria-describedby={blocker ? `scope-${scope.replace(':', '-')}-why` : undefined}
									class="mt-0.5"
								/>
								<span class="grid gap-0.5 leading-tight {blocker ? 'opacity-60' : ''}">
									<span class="font-mono text-[12.5px]">{scope}</span>
									<span class="text-sm text-gray-11">{SCOPE_LABEL[scope]()}</span>
									{#if blocker}
										<span id="scope-{scope.replace(':', '-')}-why" class="sr-only">{blocker}</span>
									{/if}
								</span>
							</label>
						{/each}
						<FieldError id="token-scopes-error" message={form.fields.scopes} />
					</fieldset>
					<div class="grid gap-1.5">
						<span id="token-project-label" class="text-sm font-medium">{m.tokens_project()}</span>
						<Select.Root
							type="single"
							value={projectId}
							onValueChange={(value) => (projectId = value)}
						>
							<Select.Trigger class="w-full" aria-labelledby="token-project-label">
								{projectLabel}
							</Select.Trigger>
							<Select.Content>
								<Select.Item value="" label={m.tokens_all_projects()}>
									{m.tokens_all_projects()}
								</Select.Item>
								{#each projects as project (project.id)}
									<Select.Item value={project.id} label={project.name}>{project.name}</Select.Item>
								{/each}
							</Select.Content>
						</Select.Root>
					</div>
					<div class="grid gap-1.5">
						<span id="token-expiry-label" class="text-sm font-medium">{m.tokens_expiry()}</span>
						<Select.Root
							type="single"
							value={String(expiry)}
							onValueChange={(value) => (expiry = Number(value) as Expiry)}
						>
							<Select.Trigger class="w-full" aria-labelledby="token-expiry-label">
								{expiryLabel(expiry)}
							</Select.Trigger>
							<Select.Content>
								{#each EXPIRY_OPTIONS as days (days)}
									<Select.Item value={String(days)} label={expiryLabel(days)}>
										{expiryLabel(days)}
									</Select.Item>
								{/each}
							</Select.Content>
						</Select.Root>
					</div>
				</div>
				<Sheet.Footer class="flex-row justify-end gap-2 border-t px-5 py-3">
					<Sheet.Close>
						{#snippet child({ props })}
							<Button variant="outline" {...props}>{m.action_cancel()}</Button>
						{/snippet}
					</Sheet.Close>
					<Button type="submit" disabled={form.pending}>
						{form.pending ? m.state_working() : m.tokens_create()}
					</Button>
				</Sheet.Footer>
			</form>
		{/if}
	</Sheet.Content>
</Sheet.Root>
