<script lang="ts" module>
	import { tabIntent } from '#lib/components/common/Lazy.svelte';

	// The sections after Users load when they are opened, or when the pointer or the focus
	// reaches their tab.
	const VIEWS = {
		'sign-in': () => import('#lib/features/enduser/SignInView.svelte'),
		attributes: () => import('#lib/features/enduser/AttributesView.svelte'),
		webhooks: () => import('#lib/features/webhooks/WebhooksView.svelte')
	};
	const onintent = tabIntent(VIEWS);
</script>

<script lang="ts">
	import Lazy from '#lib/components/common/Lazy.svelte';
	import { page } from '$app/state';
	import EmptyState from '#lib/components/common/EmptyState.svelte';
	import PageHeader from '#lib/components/common/PageHeader.svelte';
	import PillarUnavailable from '#lib/components/common/PillarUnavailable.svelte';
	import QueryError from '#lib/components/common/QueryError.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { projectAuthQuery, workspaceAuthQuery } from '#lib/features/enduser/api.js';
	import SignInState from '#lib/features/enduser/SignInState.svelte';
	import UsersView from '#lib/features/enduser/UsersView.svelte';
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
	// Users and attributes live in the workspace database: until it is there the API has no
	// answer (503), so the page shows the wait and the way to its reason.
	const signIn = createQuery(() => ({
		...workspaceAuthQuery(ws.id),
		enabled: shell.has('auth')
	}));
	const preparing = $derived(
		signIn.data?.enabled === true &&
			signIn.data.state === 'preparing' &&
			(tab === '' || tab === 'attributes')
	);
</script>

<svelte:document onpointerover={onintent} onfocusin={onintent} ontouchstart={onintent} />

{#if !shell.has('auth')}
	<PillarUnavailable name={m.nav_auth()} />
{:else}
	<PageHeader title={(TITLE[tab] ?? m.enduser_tab_users)()}>
		{#snippet actions()}
			{#if !off && !preparing && tab === 'attributes' && shell.can('developer')}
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
	{:else if settings.isError}
		<QueryError error={settings.error} retry={() => settings.refetch()} />
	{:else if preparing}
		<EmptyState title={m.billing_preparing_title()}>
			{#snippet action()}<SignInState workspaceId={ws.id} />{/snippet}
		</EmptyState>
	{:else if settings.data && (signIn.data || signIn.isError)}
		<!-- Not before the answer: with sign-in off the API refuses every question below (409). -->
		{#key project.id}
			{#if tab === 'sign-in'}
				<Lazy load={VIEWS['sign-in']}>
					{#snippet children(SignInView)}<SignInView projectId={project.id} />{/snippet}
				</Lazy>
			{:else if tab === 'attributes'}
				<Lazy load={VIEWS.attributes}>
					{#snippet children(AttributesView)}
						<AttributesView projectId={project.id} bind:adding={addingAttribute} />
					{/snippet}
				</Lazy>
			{:else if tab === 'webhooks'}
				{#if env}
					{#key env.id}
						<Lazy load={VIEWS.webhooks}>
							{#snippet children(WebhooksView)}
								<WebhooksView
									environmentId={env.id}
									environmentName={env.name}
									production={env.kind === 'production'}
									projectId={project.id}
									projectName={project.name}
								/>
							{/snippet}
						</Lazy>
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
