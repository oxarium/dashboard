<script lang="ts">
	import { goto } from '$app/navigation';
	import { toastFailure } from '#lib/components/common/failure-toast.js';
	import { queryClient } from '#lib/api/query-client.js';
	import Card from '#lib/components/common/Card.svelte';
	import ConfirmDialog from '#lib/components/common/ConfirmDialog.svelte';
	import CopyButton from '#lib/components/common/CopyButton.svelte';
	import EmptyState from '#lib/components/common/EmptyState.svelte';
	import QueryError from '#lib/components/common/QueryError.svelte';
	import RelativeTime from '#lib/components/common/RelativeTime.svelte';
	import RowsSkeleton from '#lib/components/common/RowsSkeleton.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as DropdownMenu from '#lib/components/ui/dropdown-menu/index.js';
	import StatusBadge from '#lib/features/fleet/StatusBadge.svelte';
	import { bytes, percent } from '#lib/features/fleet/units.js';
	import { useShell } from '#lib/features/shell/context.svelte.js';
	import { to, withQuery } from '#lib/routes.js';
	import { dateTime, formatNumber, shortDate } from '#lib/i18n/format.js';
	import { m } from '#lib/paraglide/messages.js';
	import { patient } from '#lib/patient.js';
	import { cn } from '#lib/utils.js';
	import EllipsisIcon from '@lucide/svelte/icons/ellipsis';
	import { createQuery } from '@tanstack/svelte-query';
	import { toast } from 'svelte-sonner';
	import {
		computeKeys,
		pauseService,
		restart,
		resumeService,
		runNow,
		servicesQuery,
		type ServiceRuntime
	} from './api';
	import DeleteService from './DeleteService.svelte';
	import FoundApps from './FoundApps.svelte';
	import ScaleDialog from './ScaleDialog.svelte';
	import ServiceSettings from './ServiceSettings.svelte';
	import StaleServices from './StaleServices.svelte';
	import {
		canScale,
		hasTerminal,
		imageLost,
		KIND,
		memoryLimit,
		memoryUsed,
		runView,
		serviceProblem,
		serviceStatusView
	} from './status';
	import { useDeployments } from './useDeployments.svelte';

	/** What this environment runs of each service, and the few things one does to it. */
	let {
		environmentId,
		environmentName,
		production
	}: { environmentId: string; environmentName: string; production: boolean } = $props();

	const shell = useShell();
	const services = createQuery(() => servicesQuery(environmentId));
	// One that is on its way changes them.
	const deployments = useDeployments(() => environmentId);
	const fromGit = $derived(deployments.data?.pages[0]?.data[0]?.source.type === 'git');
	/** Those of the project's own code: what was added to it has a list of its own. */
	const own = $derived((services.data ?? []).filter((service) => !service.addon));
	const developer = $derived(shell.can('developer'));
	/** Changing what production runs is for admins (compute.md, permissions). */
	const mayScale = $derived(shell.can(production ? 'admin' : 'developer'));
	const mayDelete = $derived(shell.can('admin'));

	let scaling = $state<ServiceRuntime | null>(null);
	let scaleOpen = $state(false);
	let setting = $state<string | null>(null);
	let settingsOpen = $state(false);
	let deleting = $state<ServiceRuntime | null>(null);
	let deleteOpen = $state(false);
	let busy = $state<string | null>(null);

	const refresh = () => queryClient.invalidateQueries({ queryKey: computeKeys.all(environmentId) });

	// An image lost with the old server comes back with a new deployment: the deploy dialog,
	// loaded on first use.
	let deploying = $state(false);
	let deployWanted = $state(false);
	const loadDeploy = patient(() => import('./DeployDialog.svelte'), true);
	// One deployment brings every lost image back: the first such row offers it.
	const firstLost = $derived(own.find((service) => imageLost(service.status_message))?.service_id);
	function deployAgain() {
		deployWanted = true;
		deploying = true;
	}

	// What an app's compose file says is changed there, and its lost disks stand on its own page.
	const project = $derived(shell.project?.app ? undefined : shell.project);
	const diskLost = $derived(own.some((service) => service.status_message === 'disk_lost'));
	const loadLost = patient(() => import('#lib/features/apps/LostOwnDisks.svelte'));

	async function restartService(serviceId: string) {
		busy = serviceId;
		try {
			await restart(environmentId, [serviceId]);
			toast.success(m.compute_restarting({ env: environmentName }));
			await refresh();
		} catch (error) {
			toastFailure(error);
		} finally {
			busy = null;
		}
	}

	async function run(service: ServiceRuntime) {
		busy = service.service_id;
		try {
			const { held } = await runNow(environmentId, service.service_id);
			if (held) toast.info(m.compute_run_held());
			else toast.success(m.compute_run_started({ name: service.service_name }));
			await refresh();
		} catch (error) {
			toastFailure(error);
		} finally {
			busy = null;
		}
	}

	// Pausing takes a service off the air until someone resumes it, so it asks first.
	let pausing = $state<ServiceRuntime | null>(null);
	let pauseOpen = $state(false);
	async function pause() {
		const service = pausing;
		if (!service) return;
		await pauseService(environmentId, service.service_id);
		toast.success(m.compute_paused({ name: service.service_name }));
		await refresh();
	}

	/** Resumes a paused service, or keeps one running that was about to be paused. */
	async function resume(service: ServiceRuntime) {
		busy = service.service_id;
		try {
			await resumeService(environmentId, service.service_id);
			if (service.status === 'paused')
				toast.success(m.compute_resumed({ name: service.service_name }));
			await refresh();
		} catch (error) {
			// On Free, a third running project is refused: the sentence says to pause one first.
			toastFailure(error);
		} finally {
			busy = null;
		}
	}

	/** A shell in its container, which opens by itself there. */
	function terminal(service: ServiceRuntime) {
		const [ws, project] = [shell.workspace, shell.project];
		if (!ws || !project) return;
		void goto(
			withQuery(to.compute(ws.slug, project.id, environmentName, 'terminal'), {
				service: service.service_name
			})
		);
	}

	const host = (url: string) => url.replace(/^https?:\/\//, '');
	const meterTone = (share: number) =>
		share >= 95 ? 'bg-danger' : share >= 85 ? 'bg-warning-solid' : 'bg-gray-9';
</script>

<Card
	title={m.compute_tab_services()}
	count={own.length > 0 ? formatNumber(own.length) : undefined}
	flush
>
	{#if services.isPending}
		<div class="p-5"><RowsSkeleton rows={3} columns={4} /></div>
	{:else if services.isError}
		<div class="p-5">
			<QueryError error={services.error} retry={() => services.refetch()} />
		</div>
	{:else if own.length === 0}
		<div class="px-5 py-2">
			<EmptyState icon="container" title={m.compute_empty({ env: environmentName })}>
				{#snippet action()}
					<div class="flex flex-wrap items-center gap-x-3 gap-y-1">
						<p class="text-[13px] text-gray-11">{m.compute_empty_command()}</p>
						<div class="flex items-center gap-1">
							<code class="font-mono text-[13px]">oxa deploy --env {environmentName}</code>
							<CopyButton
								value="oxa deploy --env {environmentName}"
								variant="ghost"
								size="icon-sm"
							/>
						</div>
					</div>
				{/snippet}
			</EmptyState>
		</div>
	{:else}
		<!-- A change waits for a restart: said at the top of the list it is about. -->
		<StaleServices {environmentId} {environmentName} services={own} disabled={busy !== null} />
		{#if diskLost && project}
			{#await loadLost() then { default: LostOwnDisks }}
				<LostOwnDisks {project} {environmentId} {production} />
			{/await}
		{/if}
		<ul class="rows" aria-label={m.compute_tab_services()}>
			{#each own as service (service.service_id)}
				<!-- A project's own that wait for their disks: said once, above all of them. -->
				{@const problem =
					project && service.status_message === 'disk_lost'
						? null
						: serviceProblem(service.status_message, shell.cloud)}
				{@const used = memoryUsed(service)}
				{@const limit = memoryLimit(service)}
				{@const ready = service.instances.filter((one) => one.state === 'running').length}
				<li class="row flex-wrap gap-y-1 py-2 text-[13px] xl:flex-nowrap">
					<!-- The name, and under it where it answers: the address is read with the name. -->
					<div class="grid min-w-0 flex-1 gap-0.5 xl:w-52 xl:flex-none">
						<div class="flex min-w-0 items-baseline gap-2">
							<h3 class="truncate font-mono text-sm font-medium">{service.service_name}</h3>
							<span class="text-gray-11">{KIND[service.kind]()}</span>
						</div>
						{#if service.url}
							<div class="flex min-w-0 items-center gap-0.5">
								<a
									href="https://{host(service.url)}"
									target="_blank"
									rel="noreferrer"
									class="min-w-0 truncate rounded-sm font-mono text-xs text-gray-11 underline-offset-4 outline-none hover:text-foreground hover:underline focus-visible:ring-2 focus-visible:ring-ring"
								>
									{host(service.url)}
									<span class="sr-only">{m.compute_open_site({ host: host(service.url) })}</span>
								</a>
								<CopyButton value={service.url} variant="ghost" size="icon-sm" />
							</div>
						{/if}
						{#if service.kind === 'cron'}
							<p class="text-xs text-gray-11">
								<code class="font-mono">{service.schedule ?? '–'} UTC</code>
								{#if service.next_run_at}
									<span>
										· {m.compute_next_run()}
										{dateTime(service.next_run_at)}
									</span>
								{/if}
							</p>
							{#if service.last_run}
								<p class="flex flex-wrap items-center gap-x-1.5 text-xs text-gray-11">
									{m.compute_last_run()}
									<StatusBadge view={runView(service.last_run)} class="text-xs" />
									{#if service.last_run.started_at}
										<RelativeTime iso={service.last_run.started_at} />
									{/if}
								</p>
							{/if}
						{/if}
					</div>

					<div
						class="flex min-w-0 flex-wrap items-center gap-x-6 gap-y-1 max-xl:order-last max-xl:w-full xl:flex-1 xl:flex-nowrap"
					>
						{#if problem && imageLost(service.status_message)}
							<p
								class="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 xl:flex-1"
								data-testid="service-image-lost"
							>
								<span class="text-danger-text">{problem}</span>
								{#if developer && service.service_id === firstLost}
									<Button
										size="sm"
										variant="outline"
										onpointerenter={loadDeploy}
										onfocus={loadDeploy}
										onclick={deployAgain}
									>
										{m.compute_deploy_again()}
									</Button>
								{/if}
							</p>
						{:else if problem}
							<p class="min-w-0 text-danger-text xl:flex-1">{problem}</p>
						{:else if service.pause_at && service.status !== 'paused'}
							<!-- Free: no request for days. It is paused then unless someone keeps it. -->
							<p
								class="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 xl:flex-1"
								role="status"
							>
								<span class="text-warning-text">
									{m.compute_pause_notice({ date: shortDate(service.pause_at) })}
								</span>
								{#if developer}
									<Button
										size="sm"
										variant="outline"
										disabled={busy !== null}
										onclick={() => resume(service)}
									>
										{m.compute_keep_running()}
									</Button>
								{/if}
							</p>
						{:else if service.size_pending}
							<!-- A larger size was asked for: it starts when the workspace has paid for it. -->
							<p
								class="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 xl:flex-1"
								role="status"
							>
								<span class="text-warning-text">
									{m.compute_size_pending({
										size:
											service.size_pending.charAt(0).toUpperCase() + service.size_pending.slice(1)
									})}
								</span>
								<Button
									size="sm"
									variant="outline"
									href={to.workspacePlan(shell.workspace?.slug ?? '')}
								>
									{m.compute_size_pay()}
								</Button>
							</p>
						{:else}
							<span class="max-xl:hidden xl:flex-1"></span>
						{/if}

						<!-- On one line the numbers keep their width and the address gives way. -->
						<!-- Memory over instances, stacked: the row stays one line in the narrow main column. -->
						<dl class="grid min-w-0 gap-0.5">
							{#if service.kind === 'cron'}
								<!-- A cron job's schedule and runs are read under its name. -->
							{:else if service.status === 'paused'}
								<!-- Paused: nothing runs, so the one thing to say is since when. -->
								{#if service.paused_at}
									<div class="text-gray-11">
										<dt class="sr-only">{m.compute_status_paused()}</dt>
										<dd class="whitespace-nowrap"><RelativeTime iso={service.paused_at} /></dd>
									</div>
								{/if}
							{:else if service.deployment_id}
								{#if used !== null && limit === null}
									<!-- An app without a limit of its own takes what the server has. -->
									<div class="xl:w-52 xl:pl-19">
										<dt class="sr-only">{m.compute_memory()}</dt>
										<dd class="whitespace-nowrap">{bytes(used)}</dd>
									</div>
								{:else if used !== null && limit !== null}
									{@const share = percent(used, limit)}
									<div class="flex min-w-0 items-center gap-3 xl:w-52">
										<dt class="sr-only">{m.compute_memory()}</dt>
										<dd class="flex min-w-0 flex-1 items-center gap-3">
											<span
												class="h-1 w-16 shrink-0 overflow-hidden rounded-full bg-gray-4"
												aria-hidden="true"
											>
												<span
													class={cn('block h-full rounded-full', meterTone(share))}
													style:width="{Math.min(100, share)}%"
												></span>
											</span>
											<span class="whitespace-nowrap">
												{m.compute_memory_of({ used: bytes(used), limit: bytes(limit) })}
											</span>
										</dd>
									</div>
								{/if}
								{#if service.status !== 'sleeping' && !service.ended}
									<div class="text-xs text-gray-11 xl:pl-19">
										<dt class="sr-only">{m.compute_scale_instances()}</dt>
										<dd class="whitespace-nowrap">
											{m.compute_replicas({ ready, wanted: service.replicas })}
										</dd>
									</div>
								{/if}
							{/if}
						</dl>
					</div>

					<!-- Every state says its word, in a pill of its colour, in one column. -->
					<span class="flex shrink-0 xl:w-24">
						<StatusBadge pill view={serviceStatusView(service)} />
					</span>
					{#if developer && service.status === 'paused'}
						<!-- The one thing to do with a paused service is in view, not in a menu. -->
						<Button
							size="sm"
							variant="outline"
							disabled={busy !== null}
							onclick={() => resume(service)}
							aria-label="{m.compute_resume()}: {service.service_name}"
						>
							{m.compute_resume()}
						</Button>
					{:else if developer && (service.deployment_id || (project && mayDelete))}
						<DropdownMenu.Root>
							<DropdownMenu.Trigger>
								{#snippet child({ props })}
									<Button
										{...props}
										variant="ghost"
										size="icon-sm"
										class="-mr-1.5"
										aria-label="{m.field_actions()}: {service.service_name}"
									>
										<EllipsisIcon aria-hidden="true" />
									</Button>
								{/snippet}
							</DropdownMenu.Trigger>
							<DropdownMenu.Content align="end">
								<!-- One whose first deployment came to nothing has nothing to start again. -->
								{#if service.deployment_id && service.kind === 'cron'}
									<DropdownMenu.Item onSelect={() => run(service)}>
										{m.compute_run_now()}
									</DropdownMenu.Item>
								{:else if service.deployment_id}
									<DropdownMenu.Item onSelect={() => restartService(service.service_id)}>
										{m.compute_restart()}
									</DropdownMenu.Item>
								{/if}
								{#if service.deployment_id && mayScale && canScale(service)}
									<DropdownMenu.Item
										onSelect={() => {
											scaling = service;
											scaleOpen = true;
										}}
									>
										{m.compute_scale()}
									</DropdownMenu.Item>
								{/if}
								{#if mayScale && hasTerminal(service)}
									<DropdownMenu.Item onSelect={() => terminal(service)}>
										{m.compute_tab_terminal()}
									</DropdownMenu.Item>
								{/if}
								{#if project}
									<DropdownMenu.Item
										onSelect={() => {
											setting = service.service_name;
											settingsOpen = true;
										}}
									>
										{m.nav_settings()}
									</DropdownMenu.Item>
								{/if}
								{#if service.deployment_id && !service.ended}
									<DropdownMenu.Separator />
									<DropdownMenu.Item
										onSelect={() => {
											pausing = service;
											pauseOpen = true;
										}}
									>
										{m.compute_pause()}
									</DropdownMenu.Item>
								{/if}
								{#if project && mayDelete}
									{#if !service.deployment_id || service.ended}<DropdownMenu.Separator />{/if}
									<DropdownMenu.Item
										variant="destructive"
										onSelect={() => {
											deleting = service;
											deleteOpen = true;
										}}
									>
										{m.action_delete()}
									</DropdownMenu.Item>
								{/if}
							</DropdownMenu.Content>
						</DropdownMenu.Root>
					{:else}
						<span class="w-6 shrink-0 max-xl:hidden"></span>
					{/if}
				</li>
			{/each}
			{#if production && developer && project && fromGit}
				<FoundApps projectId={project.id} {environmentId} />
			{/if}
		</ul>
	{/if}
</Card>

<ScaleDialog bind:open={scaleOpen} runtime={scaling} />
{#if setting && project}
	{#key setting}
		<ServiceSettings bind:open={settingsOpen} projectId={project.id} name={setting} />
	{/key}
{/if}
{#if deleting && project}
	<DeleteService
		bind:open={deleteOpen}
		projectId={project.id}
		id={deleting.service_id}
		name={deleting.service_name}
	/>
{/if}
{#if deployWanted && shell.project && shell.workspace}
	{@const project = shell.project}
	{@const ws = shell.workspace}
	{#await loadDeploy() then { default: DeployDialog }}
		<DeployDialog
			bind:open={deploying}
			{environmentId}
			{environmentName}
			projectId={project.id}
			{production}
			ondeployed={() => goto(to.compute(ws.slug, project.id, environmentName, 'deployments'))}
		/>
	{/await}
{/if}
<ConfirmDialog
	bind:open={pauseOpen}
	title={pausing ? m.compute_pause_confirm_title({ name: pausing.service_name }) : ''}
	description={m.compute_pause_confirm_body()}
	confirmLabel={m.compute_pause()}
	tone="default"
	onConfirm={pause}
/>
