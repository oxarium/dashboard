<script lang="ts">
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
	import { to } from '#lib/routes.js';
	import { dateTime, formatNumber, shortDate } from '#lib/i18n/format.js';
	import { m } from '#lib/paraglide/messages.js';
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
	import ScaleDialog from './ScaleDialog.svelte';
	import {
		idleDuration,
		KIND,
		memoryUsed,
		runView,
		serviceProblem,
		serviceStatusView
	} from './status';

	/** What this environment runs of each service, and the few things one does to it. */
	let {
		environmentId,
		environmentName,
		production
	}: { environmentId: string; environmentName: string; production: boolean } = $props();

	const shell = useShell();
	const services = createQuery(() => servicesQuery(environmentId));
	const developer = $derived(shell.can('developer'));
	/** Changing what production runs is for admins (compute.md, permissions). */
	const mayScale = $derived(shell.can(production ? 'admin' : 'developer'));
	const stale = $derived((services.data ?? []).some((s) => s.config_stale));

	let scaling = $state<ServiceRuntime | null>(null);
	let scaleOpen = $state(false);
	let busy = $state<string | null>(null);

	const refresh = () => queryClient.invalidateQueries({ queryKey: computeKeys.all(environmentId) });

	async function restartServices(serviceIds?: string[]) {
		busy = serviceIds?.[0] ?? 'all';
		try {
			await restart(environmentId, serviceIds);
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

	const host = (url: string) => url.replace(/^https?:\/\//, '');
	const meterTone = (share: number) =>
		share >= 95 ? 'bg-danger' : share >= 85 ? 'bg-warning-solid' : 'bg-gray-9';
</script>

{#if services.isPending}
	<RowsSkeleton rows={3} columns={4} />
{:else if services.isError}
	<QueryError error={services.error} retry={() => services.refetch()} />
{:else if services.data.length === 0}
	<EmptyState icon="container" title={m.compute_empty({ env: environmentName })}>
		{#snippet action()}
			<div class="flex flex-wrap items-center gap-x-3 gap-y-1">
				<p class="text-[13px] text-gray-11">{m.compute_empty_command()}</p>
				<div class="flex items-center gap-1">
					<code class="font-mono text-[13px]">oxa deploy --env {environmentName}</code>
					<CopyButton value="oxa deploy --env {environmentName}" variant="ghost" size="icon-sm" />
				</div>
			</div>
		{/snippet}
	</EmptyState>
{:else}
	{#if stale}
		<div
			class="relative flex min-h-11 flex-wrap items-center gap-x-4 gap-y-1 pb-2 text-sm"
			role="status"
		>
			<p class="flex min-w-0 items-center gap-2">
				<span class="dot text-amber" aria-hidden="true"></span>{m.compute_stale()}
			</p>
			{#if developer}
				<Button
					size="sm"
					variant="outline"
					disabled={busy !== null}
					onclick={() => restartServices()}
				>
					{m.compute_restart_all()}
				</Button>
			{/if}
		</div>
	{/if}
	<Card title={m.compute_tab_services()} count={formatNumber(services.data.length)} flush>
		<ul class="rows" aria-label={m.compute_tab_services()}>
			{#each services.data as service (service.service_id)}
				{@const problem = serviceProblem(service.status_message, shell.cloud)}
				{@const used = memoryUsed(service)}
				{@const limit = service.resources.memory_bytes * Math.max(1, service.instances.length)}
				{@const ready = service.instances.filter((one) => one.state === 'running').length}
				<li class="row flex-wrap gap-y-1 py-2 text-[13px] xl:flex-nowrap">
					<div class="flex min-w-0 flex-1 items-baseline gap-2 xl:w-44 xl:flex-none">
						<h3 class="truncate font-mono text-sm font-medium">{service.service_name}</h3>
						<span class="text-gray-11">{KIND[service.kind]()}</span>
					</div>

					<div
						class="flex min-w-0 flex-wrap items-center gap-x-6 gap-y-1 max-xl:order-last max-xl:w-full xl:flex-1 xl:flex-nowrap"
					>
						{#if problem}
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
						{:else if service.url}
							<div class="flex min-w-0 items-center gap-0.5 xl:flex-1">
								<a
									href="https://{host(service.url)}"
									target="_blank"
									rel="noreferrer"
									class="min-w-0 truncate rounded-sm font-mono underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
								>
									{host(service.url)}
									<span class="sr-only">{m.compute_open_site({ host: host(service.url) })}</span>
								</a>
								<CopyButton value={service.url} variant="ghost" size="icon-sm" />
							</div>
						{:else}
							<span class="max-xl:hidden xl:flex-1"></span>
						{/if}

						<!-- On one line the numbers keep their width and the address gives way. -->
						<dl
							class="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-1 xl:shrink-0 xl:flex-nowrap"
						>
							{#if service.kind === 'cron'}
								<div class="flex items-baseline gap-2">
									<dt class="sr-only">{m.compute_schedule()}</dt>
									<dd class="font-mono">{service.schedule ?? '–'} UTC</dd>
								</div>
								{#if service.next_run_at}
									<div class="flex items-baseline gap-2">
										<dt class="text-gray-11">{m.compute_next_run()}</dt>
										<dd class="whitespace-nowrap">{dateTime(service.next_run_at)}</dd>
									</div>
								{/if}
								{#if service.last_run}
									<div class="flex items-center gap-2">
										<dt class="text-gray-11">{m.compute_last_run()}</dt>
										<dd class="flex items-center gap-2">
											<StatusBadge view={runView(service.last_run)} />
											{#if service.last_run.started_at}
												<RelativeTime iso={service.last_run.started_at} class="text-gray-11" />
											{/if}
										</dd>
									</div>
								{/if}
							{:else if service.status === 'paused'}
								<!-- Paused: nothing runs, so the one thing to say is since when. -->
								{#if service.paused_at}
									<div class="text-gray-11">
										<dt class="sr-only">{m.compute_status_paused()}</dt>
										<dd class="whitespace-nowrap"><RelativeTime iso={service.paused_at} /></dd>
									</div>
								{/if}
							{:else if service.deployment_id}
								{#if used !== null}
									{@const share = percent(used, limit)}
									<div class="flex items-center gap-3 xl:w-56">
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
								{#if service.status !== 'sleeping'}
									<div class="text-gray-11 xl:min-w-16">
										<dt class="sr-only">{m.compute_scale_instances()}</dt>
										<dd class="whitespace-nowrap">
											{m.compute_replicas({ ready, wanted: service.replicas })}
										</dd>
									</div>
								{/if}
								<!-- Running always is the calm case and says nothing. -->
								<!-- At least as wide as the English, wider for a longer language: never cut, -->
								<!-- never over the next cell. -->
								<div class="text-gray-11 xl:min-w-36">
									<dt class="sr-only">{m.compute_scale_sleep()}</dt>
									<dd class="whitespace-nowrap">
										{#if service.status === 'sleeping'}
											{#if service.last_request_at}
												<RelativeTime iso={service.last_request_at} />
											{/if}
										{:else if service.sleep_after_s !== null}
											{m.compute_sleeps_after({ duration: idleDuration(service.sleep_after_s) })}
										{/if}
									</dd>
								</div>
							{/if}
						</dl>
					</div>

					<!-- Every state says its word, in a pill of its colour, in one column. -->
					<span class="flex shrink-0 xl:w-28">
						<StatusBadge pill view={serviceStatusView(service.status)} />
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
					{:else if developer && service.deployment_id}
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
								{#if service.kind === 'cron'}
									<DropdownMenu.Item onSelect={() => run(service)}>
										{m.compute_run_now()}
									</DropdownMenu.Item>
								{:else}
									<DropdownMenu.Item onSelect={() => restartServices([service.service_id])}>
										{m.compute_restart()}
									</DropdownMenu.Item>
								{/if}
								{#if mayScale}
									<DropdownMenu.Item
										onSelect={() => {
											scaling = service;
											scaleOpen = true;
										}}
									>
										{m.compute_scale()}
									</DropdownMenu.Item>
								{/if}
								<DropdownMenu.Separator />
								<DropdownMenu.Item
									onSelect={() => {
										pausing = service;
										pauseOpen = true;
									}}
								>
									{m.compute_pause()}
								</DropdownMenu.Item>
							</DropdownMenu.Content>
						</DropdownMenu.Root>
					{:else}
						<span class="w-6 shrink-0 max-xl:hidden"></span>
					{/if}
				</li>
			{/each}
		</ul>
	</Card>
{/if}

<ScaleDialog bind:open={scaleOpen} runtime={scaling} />
<ConfirmDialog
	bind:open={pauseOpen}
	title={pausing ? m.compute_pause_confirm_title({ name: pausing.service_name }) : ''}
	description={m.compute_pause_confirm_body()}
	confirmLabel={m.compute_pause()}
	tone="default"
	onConfirm={pause}
/>
