<script lang="ts">
	import { queryClient } from '#lib/api/query-client.js';
	import Card from '#lib/components/common/Card.svelte';
	import { toastFailure } from '#lib/components/common/failure-toast.js';
	import QueryError from '#lib/components/common/QueryError.svelte';
	import RowsSkeleton from '#lib/components/common/RowsSkeleton.svelte';
	import Switch from '#lib/components/common/Switch.svelte';
	import * as Select from '#lib/components/ui/select/index.js';
	import { useShell } from '#lib/features/shell/context.svelte.js';
	import { m } from '#lib/paraglide/messages.js';
	import { to } from '#lib/routes.js';
	import { createQuery } from '@tanstack/svelte-query';
	import {
		authKeys,
		projectAuthQuery,
		SIGN_IN_METHODS,
		updateProjectAuth,
		workspaceAuthQuery,
		type ProjectApiAuth,
		type ProjectAuth,
		type ProjectAuthUpdate,
		type SignInMethod
	} from './api';
	import { METHOD } from './labels';
	import PasskeysCard from './PasskeysCard.svelte';

	/**
	 * Who may open an account in this project, what the project's API allows (supabase-js), and
	 * which of the workspace's ways in this project shows. A project can only turn a way off.
	 */
	let { projectId }: { projectId: string } = $props();

	const shell = useShell();
	const ws = $derived(shell.workspace?.slug ?? '');
	// Until a project says otherwise it takes new accounts as the workspace does.
	const workspace = createQuery(() => workspaceAuthQuery(shell.workspace?.id ?? ''));
	const mayEdit = $derived(shell.can('developer'));
	const admin = $derived(shell.can('admin'));
	const settings = createQuery(() => projectAuthQuery(projectId));
	const data = $derived(settings.data);
	const store = (next: ProjectAuth) => queryClient.setQueryData(authKeys.settings(projectId), next);

	let busy = $state<string>();
	async function run(key: string, call: () => Promise<ProjectAuth>) {
		busy = key;
		try {
			store(await call());
		} catch (error) {
			toastFailure(error);
		} finally {
			busy = undefined;
		}
	}

	const SIGN_UP = ['workspace', 'open', 'closed'] as const;
	type SignUp = (typeof SIGN_UP)[number];
	const signUpLabel = (rule: SignUp) =>
		rule === 'open'
			? m.signup_open_on()
			: rule === 'closed'
				? m.signup_open_off()
				: workspace.data?.signup === 'invite_only'
					? m.signup_workspace_invite()
					: m.signup_workspace_open();
	const setApi = (key: string, api_auth: NonNullable<ProjectAuthUpdate['api_auth']>) =>
		run(key, () => updateProjectAuth(projectId, { api_auth }));

	const RULES = [
		{ key: 'confirm_email', label: m.signup_confirm },
		{ key: 'anonymous', label: m.signup_anonymous },
		// A signed-in user may connect another login to the account (`linkIdentity`).
		{ key: 'manual_linking', label: m.signup_manual_linking },
		{ key: 'secure_password_change', label: m.signup_secure_password }
	] as const satisfies readonly { key: keyof ProjectApiAuth; label: () => string }[];

	// --- ways in: the workspace decides what exists, a project may turn some off
	const methods = $derived(SIGN_IN_METHODS.filter((method) => data?.methods[method] !== undefined));
	// A passkey is added by somebody who is in already: alone it lets nobody in.
	const shown = $derived(
		methods.filter((method) => method !== 'passkey' && data?.methods[method]).length
	);
	const offForWorkspace = (auth: ProjectAuth, method: SignInMethod) =>
		!auth.methods[method] && !auth.disabled_methods.includes(method);
	const toggle = (method: SignInMethod, on: boolean) => {
		const off = (data?.disabled_methods ?? []).filter((other) => other !== method);
		if (!on) off.push(method);
		return run(method, () => updateProjectAuth(projectId, { disabled_methods: off }));
	};
</script>

{#if settings.isPending}
	<RowsSkeleton rows={4} columns={2} />
{:else if settings.isError}
	<QueryError error={settings.error} retry={() => settings.refetch()} />
{:else if data}
	{@const api = data.api_auth}
	<!-- Who may join and how they sign in, side by side: each half the width. -->
	<div class="grid items-start gap-6 lg:grid-cols-2">
		<div class="grid min-w-0 gap-6">
			<Card title={m.signup_card()} flush>
				<ul class="rows">
					<li class="row flex-wrap gap-x-3 gap-y-2 py-2">
						<span id="signup-open" class="flex-1 whitespace-nowrap">{m.signup_open()}</span>
						{#if mayEdit}
							<Select.Root
								type="single"
								value={api.signup ?? 'workspace'}
								disabled={busy !== undefined}
								onValueChange={(next) =>
									setApi('signup', {
										signup: next === 'open' || next === 'closed' ? next : null
									})}
							>
								<Select.Trigger size="sm" class="max-w-full" aria-labelledby="signup-open">
									{signUpLabel(api.signup ?? 'workspace')}
								</Select.Trigger>
								<Select.Content>
									{#each SIGN_UP as rule (rule)}
										<Select.Item value={rule} label={signUpLabel(rule)}>
											{signUpLabel(rule)}
										</Select.Item>
									{/each}
								</Select.Content>
							</Select.Root>
						{:else}
							<span class="text-gray-11">{signUpLabel(api.signup ?? 'workspace')}</span>
						{/if}
					</li>
					{#each RULES as rule (rule.key)}
						<li class="row gap-3">
							<span id="signup-{rule.key}" class="flex-1">{rule.label()}</span>
							<span class={api[rule.key] ? 'text-success-text' : 'text-gray-11'}>
								{api[rule.key] ? m.state_on() : m.state_off()}
							</span>
							<Switch
								checked={api[rule.key]}
								labelledby="signup-{rule.key}"
								disabled={!mayEdit || busy !== undefined}
								onchange={(next) => setApi(rule.key, { [rule.key]: next })}
							/>
						</li>
					{/each}
				</ul>
			</Card>
			{#if api.passkeys}
				<PasskeysCard {projectId} passkeys={api.passkeys} {mayEdit} onsaved={store} />
			{/if}
		</div>

		<Card title={m.enduser_methods()} flush>
			<ul class="rows">
				{#each methods as method (method)}
					{@const on = data.methods[method] === true}
					{@const last = on && shown === 1 && method !== 'passkey'}
					<li class="row flex-wrap gap-x-3 gap-y-1">
						<span id="method-{method}" class="flex-1 whitespace-nowrap">{METHOD[method]()}</span>
						{#if offForWorkspace(data, method)}
							<span class="text-gray-11">{m.enduser_method_off_workspace()}</span>
							{#if admin}
								<a
									href={to.workspaceAuth(ws)}
									class="ml-auto rounded text-sm text-accent-text underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
								>
									{m.signup_enable_workspace()}
								</a>
							{/if}
						{:else}
							<span class={on ? 'text-success-text' : 'text-gray-11'}>
								{on ? m.state_on() : m.state_off()}
							</span>
							<Switch
								checked={on}
								labelledby="method-{method}"
								describedby={last ? 'method-last' : undefined}
								disabled={!mayEdit || last || busy !== undefined}
								onchange={(next) => toggle(method, next)}
							/>
						{/if}
					</li>
				{/each}
				{#if mayEdit && shown === 1}
					<li class="row text-[13px] text-gray-11">
						<p id="method-last">{m.enduser_method_last()}</p>
					</li>
				{/if}
			</ul>
		</Card>
	</div>
{/if}
