<script lang="ts">
	import { page } from '$app/state';
	import EmptyState from '#lib/components/common/EmptyState.svelte';
	import PageHeader from '#lib/components/common/PageHeader.svelte';
	import PillarUnavailable from '#lib/components/common/PillarUnavailable.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { projectAuthQuery } from '#lib/features/enduser/api.js';
	import AttributesView from '#lib/features/enduser/AttributesView.svelte';
	import SignInView from '#lib/features/enduser/SignInView.svelte';
	import UsersView from '#lib/features/enduser/UsersView.svelte';
	import WebhooksView from '#lib/features/webhooks/WebhooksView.svelte';
	import { useShell } from '#lib/features/shell/context.svelte.js';
	import { m } from '#lib/paraglide/messages.js';
	import { to } from '#lib/routes.js';
	import { createQuery } from '@tanstack/svelte-query';

	const shell = useShell();
	const ws = $derived(shell.workspace!);
	const project = $derived(shell.project!);
	const tab = $derived(page.params.tab ?? '');
	const TITLE: Record<string, () => string> = {
		'sign-in': m.enduser_tab_signin,
		attributes: m.enduser_tab_attributes,
		webhooks: m.webhook_tab
	};
	const env = $derived(shell.environment);
	let addingAttribute = $state(false);

	// Sign-in is the workspace's to turn on; until then a project has nothing to show.
	const settings = createQuery(() => ({
		...projectAuthQuery(project.id),
		enabled: shell.has('auth')
	}));
	const off = $derived(settings.data?.enabled === false);
</script>

{#if !shell.has('auth')}
	<PillarUnavailable name={m.nav_auth()} />
{:else}
	<PageHeader title={(TITLE[tab] ?? m.enduser_tab_users)()}>
		{#snippet actions()}
			{#if !off && tab === 'attributes' && shell.can('developer')}
				<Button onclick={() => (addingAttribute = true)}>{m.enduser_attr_add()}</Button>
			{/if}
		{/snippet}
	</PageHeader>
	{#if off}
		<EmptyState
			title={m.enduser_off_title()}
			{...shell.can('admin') ? {} : { note: m.enduser_off_note() }}
		>
			{#snippet action()}
				{#if shell.can('admin')}
					<Button href={to.workspaceAuth(ws.slug)}>{m.enduser_turn_on()}</Button>
				{/if}
			{/snippet}
		</EmptyState>
	{:else}
		{#key project.id}
			{#if tab === 'sign-in'}
				<SignInView projectId={project.id} />
			{:else if tab === 'attributes'}
				<AttributesView projectId={project.id} bind:adding={addingAttribute} />
			{:else if tab === 'webhooks'}
				{#if env}
					{#key env.id}
						<WebhooksView
							environmentId={env.id}
							environmentName={env.name}
							production={env.kind === 'production'}
							projectId={project.id}
							projectName={project.name}
						/>
					{/key}
				{/if}
			{:else if !shell.can('developer')}
				<!-- Emails are personal data: the API lists people for developers and above only. -->
				<EmptyState title={m.enduser_needs_developer()} />
			{:else}
				<UsersView projectId={project.id} />
			{/if}
		{/key}
	{/if}
{/if}
