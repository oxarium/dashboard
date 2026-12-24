<script lang="ts">
	import { proposalApi, unwrap } from '#lib/api/client.js';
	import { queryClient } from '#lib/api/query-client.js';
	import Card from '#lib/components/common/Card.svelte';
	import { toastFailure } from '#lib/components/common/failure-toast.js';
	import QueryError from '#lib/components/common/QueryError.svelte';
	import RowsSkeleton from '#lib/components/common/RowsSkeleton.svelte';
	import Switch from '#lib/components/common/Switch.svelte';
	import WaitingForBackend from '#lib/components/common/WaitingForBackend.svelte';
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
		type ProjectAuth,
		type SignInMethod
	} from './api';
	import { METHOD } from './labels';

	/**
	 * Who may open an account in this project, whether the address is confirmed first, and which
	 * of the workspace's ways in this project shows. A project can only turn a way off.
	 */
	let { projectId }: { projectId: string } = $props();

	/** Sign-up per project (draft): open or closed, and confirmation of the address (on by default). */
	type SignUp = { open: boolean; confirm_email: boolean };
	type Settings = ProjectAuth & { signup?: SignUp };

	const shell = useShell();
	const ws = $derived(shell.workspace?.slug ?? '');
	// A workspace that takes invitations only keeps every project closed.
	const workspace = createQuery(() => workspaceAuthQuery(shell.workspace?.id ?? ''));
	const inviteOnly = $derived(workspace.data?.signup === 'invite_only');
	const mayEdit = $derived(shell.can('developer'));
	const admin = $derived(shell.can('admin'));
	const settings = createQuery(() => projectAuthQuery(projectId));
	const data = $derived<Settings | undefined>(settings.data);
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

	// A proposed field: the mock answers it until the contract has it.
	const setSignUp = (change: Partial<SignUp>) =>
		run(
			'signup',
			async () =>
				(await unwrap(
					proposalApi.PATCH('/v1/projects/{project_id}/auth', {
						params: { path: { project_id: projectId } },
						body: { signup: { ...data?.signup, ...change } }
					})
				)) as ProjectAuth
		);

	// A signed-in user may connect another login to the account (`linkIdentity`); off by default.
	const setLinking = (manual_linking: boolean) =>
		run('linking', () => updateProjectAuth(projectId, { api_auth: { manual_linking } }));

	// --- ways in: the workspace decides what exists, a project may turn some off
	const shown = $derived(SIGN_IN_METHODS.filter((method) => data?.methods[method]).length);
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
	{#snippet linking()}
		{#if data?.api_auth}
			<li class="row gap-3">
				<span id="signup-linking" class="flex-1">{m.signup_manual_linking()}</span>
				<span class={data.api_auth.manual_linking ? 'text-success-text' : 'text-gray-11'}>
					{data.api_auth.manual_linking ? m.state_on() : m.state_off()}
				</span>
				<Switch
					checked={data.api_auth.manual_linking}
					labelledby="signup-linking"
					disabled={!mayEdit || busy !== undefined}
					onchange={setLinking}
				/>
			</li>
		{/if}
	{/snippet}
	<!-- Who may join and how they sign in, side by side: each half the width. -->
	<div class="grid items-start gap-6 lg:grid-cols-2">
		<Card title={m.signup_card()} flush>
			{#if !data.signup}
				<div class="p-5"><WaitingForBackend name={m.signup_card()} /></div>
				{#if data.api_auth}<ul class="rows border-t border-line">{@render linking()}</ul>{/if}
			{:else}
				<ul class="rows">
					<li class="row gap-3">
						<span id="signup-open" class="flex-1">{m.signup_open()}</span>
						{#if inviteOnly}
							<span class="text-gray-11">{m.signup_closed_workspace()}</span>
						{:else}
							<span class={data.signup.open ? 'text-success-text' : 'text-gray-11'}>
								{data.signup.open ? m.signup_open_on() : m.signup_open_off()}
							</span>
							<Switch
								checked={data.signup.open}
								labelledby="signup-open"
								disabled={!mayEdit || busy !== undefined}
								onchange={(open) => setSignUp({ open })}
							/>
						{/if}
					</li>
					<li class="row gap-3">
						<span id="signup-confirm" class="flex-1">{m.signup_confirm()}</span>
						<span class={data.signup.confirm_email ? 'text-success-text' : 'text-gray-11'}>
							{data.signup.confirm_email ? m.state_on() : m.state_off()}
						</span>
						<Switch
							checked={data.signup.confirm_email}
							labelledby="signup-confirm"
							disabled={!mayEdit || busy !== undefined}
							onchange={(confirm_email) => setSignUp({ confirm_email })}
						/>
					</li>
					{@render linking()}
				</ul>
			{/if}
		</Card>

		<Card title={m.enduser_methods()} flush>
			<ul class="rows">
				{#each SIGN_IN_METHODS as method (method)}
					{@const on = data.methods[method]}
					{@const last = on && shown === 1}
					<li class="row gap-3">
						<span id="method-{method}" class="flex-1">{METHOD[method]()}</span>
						{#if offForWorkspace(data, method)}
							<span class="text-gray-11">{m.enduser_method_off_workspace()}</span>
							{#if admin}
								<a
									href={to.workspaceAuth(ws)}
									class="rounded text-sm text-accent-text underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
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
