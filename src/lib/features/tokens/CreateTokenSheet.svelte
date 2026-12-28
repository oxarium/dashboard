<script lang="ts">
	import { keys } from '#lib/api/keys.js';
	import { queryClient } from '#lib/api/query-client.js';
	import type { ApiTokenCreated, Project, Role, TokenScope } from '#lib/api/types.js';
	import { TOKEN_SCOPES } from '#lib/api/types.js';
	import CopyButton from '#lib/components/common/CopyButton.svelte';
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
	import { loginLine } from '#lib/features/compute/first-deploy.js';
	import { useShell } from '#lib/features/shell/context.svelte.js';
	import { m } from '#lib/paraglide/messages.js';
	import { onDestroy } from 'svelte';
	import { createToken } from './api';
	import {
		DEFAULT_SCOPES,
		DEFAULT_EXPIRY,
		DEPLOY_SCOPES,
		EXPIRY_OPTIONS,
		SCOPE_AREAS,
		SCOPE_LABEL,
		SCOPE_SETS,
		scopeAllowed,
		scopeBlocker,
		scopeSet,
		toggleScope,
		type Expiry
	} from './scopes';

	let {
		open = $bindable(false),
		deploying = false,
		workspaceId,
		projects,
		role
	}: {
		open?: boolean;
		/** Opened on the way to a first deploy: filled in for `oxa`, one click from the token. */
		deploying?: boolean;
		workspaceId: string;
		projects: Project[];
		role: Role | undefined;
	} = $props();

	const shell = useShell();
	/** A server without sandboxes may be one that does not know their permission: not offered. */
	const known = (scope: TokenScope) => scope !== 'sandboxes:run' || shell.has('sandboxes');
	const areas = $derived(
		SCOPE_AREAS.filter((area) => [area.read, area.change].some((scope) => scope && known(scope)))
	);

	let name = $state('');
	let scopes = $state<TokenScope[]>([...DEFAULT_SCOPES]);
	let projectId = $state<string>('');
	let expiry = $state<Expiry>(DEFAULT_EXPIRY);
	/** The secret is shown once and dropped from memory when the sheet closes. */
	let created = $state<ApiTokenCreated | null>(null);
	let formEl = $state<HTMLFormElement | null>(null);
	const form = new FormController(() => formEl);

	function reset() {
		created = null;
		name = '';
		scopes = [...DEFAULT_SCOPES];
		projectId = '';
		expiry = DEFAULT_EXPIRY;
	}
	$effect(() => {
		if (!open) reset();
	});
	$effect(() => {
		if (!open || !deploying) return;
		name = 'oxa';
		scopes = [...DEPLOY_SCOPES];
	});
	onDestroy(reset);
	onDestroy(onClientReset(reset));

	const login = loginLine();
	const chosenSet = $derived(scopeSet(scopes, known));
	const expiryLabel = (days: Expiry) => m.tokens_expiry_days({ days });
	const projectLabel = $derived(
		projects.find((p) => p.id === projectId)?.name ?? m.tokens_all_projects()
	);

	function toggle(scope: TokenScope, checked: boolean) {
		scopes = toggleScope(scopes, scope, checked);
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
				expires_in_days: expiry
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
					<div class="mt-3 grid gap-2" data-testid="token-login">
						<h3 class="text-sm font-medium">{m.tokens_login()}</h3>
						<div class="flex items-stretch gap-2">
							<code
								class="min-w-0 flex-1 rounded-lg border border-line-strong bg-gray-2 px-2.5 py-1.5 font-mono text-[13px] leading-5 break-all select-all"
							>
								{login}
							</code>
							<CopyButton value={login} name={m.first_deploy_login_copy()} />
						</div>
						<p class="text-sm text-gray-11">{m.tokens_login_hint()}</p>
					</div>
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
					<FormError message={form.error} calm={form.calm} />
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
						<div
							role="radiogroup"
							aria-label={m.tokens_for()}
							class="mb-1 inline-flex w-fit rounded-md border border-input bg-sheet p-0.5"
						>
							{#each SCOPE_SETS as set (set.id)}
								<label
									class="cursor-pointer rounded-[5px] px-2.5 py-1 text-[13px] font-medium text-gray-11 has-checked:bg-accent-subtle has-checked:text-accent-text has-focus-visible:ring-2 has-focus-visible:ring-ring"
								>
									<input
										type="radio"
										name="token-for"
										value={set.id}
										checked={chosenSet === set.id}
										onchange={() => {
											scopes = set.scopes.filter(known);
											form.clear('scopes');
										}}
										class="sr-only"
									/>
									{set.label()}
								</label>
							{/each}
						</div>
						<!-- One row per area: a box to read it, one to change it. The row owns its line, so
						     the line runs straight over the whole width whatever a cell holds. -->
						<div class="grid text-sm" data-testid="token-scope-grid">
							<div
								class="grid h-8 grid-cols-[minmax(0,1fr)_4.5rem_4.5rem] items-center"
								aria-hidden="true"
							>
								<span></span>
								<span class="text-center text-[13px] text-gray-11">{m.tokens_read()}</span>
								<span class="text-center text-[13px] text-gray-11">{m.tokens_change()}</span>
							</div>
							{#each areas as area (area.id)}
								<div
									class="grid h-10 grid-cols-[minmax(0,1fr)_4.5rem_4.5rem] items-center border-t border-line"
									data-testid="token-scope-row"
								>
									<span class="truncate">{area.label()}</span>
									{#each [area.read, area.change] as scope, i (i)}
										<span class="flex justify-center">
											{#if scope}
												{@const blocker = scopeBlocker(role, scope)}
												<span class="flex" data-tooltip={blocker ?? SCOPE_LABEL[scope]()}>
													<Checkbox
														checked={!blocker && scopes.includes(scope)}
														disabled={blocker !== null}
														onCheckedChange={(checked) => toggle(scope, checked)}
														aria-label={m.tokens_scope_box({
															area: area.label(),
															what: i === 0 ? m.tokens_read() : m.tokens_change()
														})}
														data-scope={scope}
													/>
												</span>
											{/if}
										</span>
									{/each}
								</div>
							{/each}
						</div>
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
