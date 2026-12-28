<script lang="ts" module>
	import { tabIntent } from '#lib/components/common/Lazy.svelte';

	// The sections after Services load when they are opened, or when the pointer or the focus
	// reaches their tab: a visit to Compute should not pay for the log viewer.
	const VIEWS = {
		deployments: () => import('#lib/features/compute/DeploymentsView.svelte'),
		domains: () => import('#lib/features/compute/DomainsView.svelte'),
		logs: () => import('#lib/features/compute/LogsView.svelte'),
		terminal: () => import('#lib/features/compute/TerminalView.svelte'),
		sandboxes: () => import('#lib/features/sandboxes/SandboxesView.svelte')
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
	import AddonsCard from '#lib/features/addons/AddonsCard.svelte';
	import { projectAppQuery } from '#lib/features/apps/api.js';
	import { domainsQuery, servicesQuery } from '#lib/features/compute/api.js';
	import { deploySettingsQuery } from '#lib/features/compute/deploys-api.js';
	import DisksCard from '#lib/features/compute/DisksCard.svelte';
	import RecentDeploys from '#lib/features/compute/RecentDeploys.svelte';
	import ServicesView from '#lib/features/compute/ServicesView.svelte';
	import { projectSummaryQuery } from '#lib/features/projects/summary.js';
	import Domains from '#lib/features/today/Domains.svelte';
	import LiveDeploy from '#lib/features/today/LiveDeploy.svelte';
	import Services from '#lib/features/today/Services.svelte';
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
		services: m.compute_tab_services,
		deployments: m.compute_tab_deployments,
		domains: m.compute_tab_domains,
		logs: m.compute_tab_logs,
		terminal: m.compute_tab_terminal,
		sandboxes: m.sandboxes_title
	};
	const production = $derived(env?.kind === 'production');

	// The dialog loads on first use: most visits only look.
	let deploying = $state(false);
	let deployWanted = $state(false);
	const loadDeploy = patient(() => import('#lib/features/compute/DeployDialog.svelte'), true);
	// An app gets a new version on its own page, unless a compose file of the repository says what it is.
	const app = createQuery(() => ({
		...projectAppQuery(project.id),
		enabled: shell.has('apps') && Boolean(project.app)
	}));
	const canDeploy = $derived(
		(tab === '' || tab === 'services' || tab === 'deployments') &&
			shell.can('developer') &&
			(!project.app || Boolean(app.data?.file))
	);
	let addingDomain = $state(false);
	let making = $state(false);
	// The deployment that serves: the same request as the shell's, answered from the cache.
	const summary = createQuery(() => ({
		...projectSummaryQuery(project.id, data.environmentId),
		enabled: tab === ''
	}));
	// Same cache entry as the Services tab: an environment with none gets its first-run state.
	const services = createQuery(() => ({
		...servicesQuery(data.environmentId),
		enabled: tab === '' || tab === 'domains'
	}));
	/** What runs is the project's own code: with nothing but an add-on it is still to be deployed. */
	const deployed = $derived((services.data ?? []).some((service) => !service.addon));
	/** An app from the store is what its compose file says: nothing is added to it. */
	const extensible = $derived(shell.has('addons') && !project.app);
	// A domain leads to a service that has an address: there is nothing to add it to before.
	const addressed = $derived((services.data ?? []).some((service) => service.url));
	// Same cache entry as the Domains tab: no "Add domain" on a server without domains.
	const domains = createQuery(() => ({
		...domainsQuery(data.environmentId),
		enabled: tab === 'domains' && shell.has('domains')
	}));
	// The same request as the list's: a project can have them switched off.
	const deploys = createQuery(() => ({
		...deploySettingsQuery(project.id),
		enabled: tab === 'sandboxes' && shell.has('sandboxes') && shell.has('deploys')
	}));
	const canMake = $derived(
		tab === 'sandboxes' &&
			shell.has('sandboxes') &&
			shell.can('developer') &&
			deploys.data?.sandboxes !== 'off'
	);
</script>

<svelte:document onpointerover={onintent} onfocusin={onintent} ontouchstart={onintent} />

{#if !shell.has('compute')}
	<PillarUnavailable name={m.nav_compute()} />
{:else if tab === 'sandboxes' && !shell.has('sandboxes')}
	<PillarUnavailable name={m.sandboxes_title()} />
{:else if env}
	<PageHeader title={(TITLE[tab] ?? m.compute_tab_overview)()}>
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
			{#if tab === 'domains' && addressed && shell.can('admin') && shell.has('domains') && !notOnServer(domains.error)}
				<Button onclick={() => (addingDomain = true)}>{m.compute_domain_add()}</Button>
			{/if}
			{#if canMake}
				<Button onclick={() => (making = true)}>{m.sandbox_new()}</Button>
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
		{:else if tab === 'services'}
			<div class="grid gap-6">
				<ServicesView environmentId={env.id} environmentName={env.name} {production} />
				{#if !project.app}<DisksCard environmentId={env.id} {production} />{/if}
				{#if extensible}
					<AddonsCard environmentId={env.id} environmentName={env.name} {production} />
				{/if}
			</div>
		{:else if tab === 'logs'}
			<Lazy load={VIEWS.logs}>
				{#snippet children(LogsView)}<LogsView environmentId={env.id} />{/snippet}
			</Lazy>
		{:else if tab === 'terminal'}
			<Lazy load={VIEWS.terminal}>
				{#snippet children(TerminalView)}
					<TerminalView environmentId={env.id} environmentName={env.name} {production} />
				{/snippet}
			</Lazy>
		{:else if tab === 'sandboxes'}
			<Lazy load={VIEWS.sandboxes}>
				{#snippet children(SandboxesView)}
					<SandboxesView environmentId={env.id} environmentName={env.name} bind:making />
				{/snippet}
			</Lazy>
		{:else}
			<!-- Overview: what runs, and what was shipped, lead; what serves and where it answers
			     stand in the rail. -->
			<div class="grid items-start gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(19rem,1fr)]">
				<div class="grid min-w-0 gap-6">
					<!-- The compact list once there are services; while loading, with none yet, or when the
					     list cannot be read, the Services view says which (skeleton, first-run state or
					     notice), as on its own tab. -->
					{#if deployed}
						<Services
							environmentId={env.id}
							environmentName={env.name}
							release={summary.data && (summary.data.compute?.active_deployment?.id ?? null)}
							compute={to.compute(ws.slug, project.id, env.name, 'services')}
							more={m.compute_all_services()}
						/>
					{:else}
						<ServicesView environmentId={env.id} environmentName={env.name} {production} />
						{#if extensible}
							<AddonsCard environmentId={env.id} environmentName={env.name} {production} brief />
						{/if}
					{/if}
					<RecentDeploys
						environmentId={env.id}
						activeId={summary.data?.compute?.active_deployment?.id ?? null}
						deployments={to.compute(ws.slug, project.id, env.name, 'deployments')}
					/>
				</div>
				<div class="grid min-w-0 gap-6">
					{#if summary.data?.compute?.active_deployment}
						<LiveDeploy
							projectId={project.id}
							environmentId={env.id}
							activeId={summary.data.compute.active_deployment.id}
							deployments={to.compute(ws.slug, project.id, env.name, 'deployments')}
							variables={to.variables(ws.slug, project.id, env.name)}
						/>
					{/if}
					{#if shell.has('domains')}
						<Domains
							environmentId={env.id}
							domains={to.compute(ws.slug, project.id, env.name, 'domains')}
						/>
					{/if}
				</div>
			</div>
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
