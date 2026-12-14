<script lang="ts">
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import { notOnServer } from '#lib/api/errors.js';
	import PageHeader from '#lib/components/common/PageHeader.svelte';
	import PillarUnavailable from '#lib/components/common/PillarUnavailable.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { domainsQuery } from '#lib/features/compute/api.js';
	import DeploymentsView from '#lib/features/compute/DeploymentsView.svelte';
	import DomainsView from '#lib/features/compute/DomainsView.svelte';
	import LogsView from '#lib/features/compute/LogsView.svelte';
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
	const loadDeploy = () => import('#lib/features/compute/DeployDialog.svelte');
	const canDeploy = $derived((tab === '' || tab === 'deployments') && shell.can('developer'));
	let addingDomain = $state(false);
	// Same cache entry as the Domains tab: no "Add domain" on a server without domains.
	const domains = createQuery(() => ({
		...domainsQuery(data.environmentId),
		enabled: tab === 'domains' && shell.has('domains')
	}));
</script>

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
			<DeploymentsView environmentId={env.id} environmentName={env.name} {production} />
		{:else if tab === 'domains'}
			<DomainsView environmentId={env.id} bind:adding={addingDomain} />
		{:else if tab === 'logs'}
			<LogsView environmentId={env.id} />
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
