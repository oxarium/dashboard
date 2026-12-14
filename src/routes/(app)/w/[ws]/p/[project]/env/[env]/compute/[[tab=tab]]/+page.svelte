<script lang="ts" module>
	import { tabIntent } from '#lib/components/common/Lazy.svelte';

	// The sections after Services load when they are opened, or when the pointer or the focus
	// reaches their tab: a visit to Compute should not pay for the log viewer.
	const VIEWS = {
		deployments: () => import('#lib/features/compute/DeploymentsView.svelte'),
		domains: () => import('#lib/features/compute/DomainsView.svelte'),
		logs: () => import('#lib/features/compute/LogsView.svelte')
	};
	const onintent = tabIntent(VIEWS);
</script>

<script lang="ts">
	import { patient } from '#lib/patient.js';
	import Lazy from '#lib/components/common/Lazy.svelte';
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import { notOnServer } from '#lib/api/errors.js';
	import PageHeader from '#lib/components/common/PageHeader.svelte';
	import PillarUnavailable from '#lib/components/common/PillarUnavailable.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { domainsQuery } from '#lib/features/compute/api.js';
	import ServicesView from '#lib/features/compute/ServicesView.svelte';
	import { useShell } from '#lib/features/shell/context.svelte.js';
	import { m } from '#lib/paraglide/messages.js';
	import { to } from '#lib/routes.js';
	import { createQuery } from '@tanstack/svelte-query';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	const shell = useShell();
	const ws = $derived(shell.workspace!);
	const project = $derived(shell.project!);
	const env = $derived(shell.environments.find((e) => e.id === data.environmentId));
	const tab = $derived(page.params.tab ?? '');
	const TITLE: Record<string, () => string> = {
		deployments: m.compute_tab_deployments,
		domains: m.compute_tab_domains,
		logs: m.compute_tab_logs
	};
	const production = $derived(env?.kind === 'production');

	// The dialog loads on first use: most visits only look.
	let deploying = $state(false);
	let deployWanted = $state(false);
	const loadDeploy = patient(() => import('#lib/features/compute/DeployDialog.svelte'), true);
	const canDeploy = $derived((tab === '' || tab === 'deployments') && shell.can('developer'));
	let addingDomain = $state(false);
	// Same cache entry as the Domains tab: no "Add domain" on a server without domains.
	const domains = createQuery(() => ({
		...domainsQuery(data.environmentId),
		enabled: tab === 'domains' && shell.has('domains')
	}));
</script>

<svelte:document onpointerover={onintent} onfocusin={onintent} ontouchstart={onintent} />

{#if !shell.has('compute')}
	<PillarUnavailable name={m.nav_compute()} />
{:else if env}
	<PageHeader title={(TITLE[tab] ?? m.compute_tab_services)()}>
		{#snippet actions()}
			{#if canDeploy}
				<Button
					onpointerenter={loadDeploy}
					onfocus={loadDeploy}
					onclick={() => {
						deployWanted = true;
						deploying = true;
					}}
				>
					{m.compute_new_action()}
				</Button>
			{/if}
			{#if tab === 'domains' && shell.can('admin') && shell.has('domains') && !notOnServer(domains.error)}
				<Button onclick={() => (addingDomain = true)}>{m.compute_domain_add()}</Button>
			{/if}
		{/snippet}
	</PageHeader>

	{#key env.id}
		{#if tab === 'deployments'}
			<Lazy load={VIEWS.deployments}>
				{#snippet children(DeploymentsView)}
					<DeploymentsView environmentId={env.id} environmentName={env.name} {production} />
				{/snippet}
			</Lazy>
		{:else if tab === 'domains'}
			<Lazy load={VIEWS.domains}>
				{#snippet children(DomainsView)}
					<DomainsView environmentId={env.id} bind:adding={addingDomain} />
				{/snippet}
			</Lazy>
		{:else if tab === 'logs'}
			<Lazy load={VIEWS.logs}>
				{#snippet children(LogsView)}<LogsView environmentId={env.id} />{/snippet}
			</Lazy>
		{:else}
			<ServicesView environmentId={env.id} environmentName={env.name} {production} />
		{/if}
	{/key}
	{#if deployWanted}
		{#await loadDeploy() then { default: DeployDialog }}
			<DeployDialog
				bind:open={deploying}
				environmentId={env.id}
				environmentName={env.name}
				projectId={project.id}
				{production}
				ondeployed={() => goto(to.compute(ws.slug, project.id, env.name, 'deployments'))}
			/>
		{/await}
	{/if}
{/if}
