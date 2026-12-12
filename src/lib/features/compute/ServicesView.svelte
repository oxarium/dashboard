<script lang="ts">
	import { queryClient } from '#lib/api/query-client.js';
	import CopyButton from '#lib/components/common/CopyButton.svelte';
	import EmptyState from '#lib/components/common/EmptyState.svelte';
	import QueryError from '#lib/components/common/QueryError.svelte';
	import RelativeTime from '#lib/components/common/RelativeTime.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as DropdownMenu from '#lib/components/ui/dropdown-menu/index.js';
	import { Skeleton } from '#lib/components/ui/skeleton/index.js';
	import { describeError } from '#lib/api/errors.js';
	import StatusBadge from '#lib/features/fleet/StatusBadge.svelte';
	import { bytes, percent } from '#lib/features/fleet/units.js';
	import { useShell } from '#lib/features/shell/context.svelte.js';
	import { dateTime } from '#lib/i18n/format.js';
	import { m } from '#lib/paraglide/messages.js';
	import { cn } from '#lib/utils.js';
	import CpuIcon from '@lucide/svelte/icons/cpu';
	import EllipsisIcon from '@lucide/svelte/icons/ellipsis';
	import ExternalLinkIcon from '@lucide/svelte/icons/external-link';
	import RotateCwIcon from '@lucide/svelte/icons/rotate-cw';
	import { createQuery } from '@tanstack/svelte-query';
	import { toast } from 'svelte-sonner';
	import { computeKeys, restart, runNow, servicesQuery, type ServiceRuntime } from './api';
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
			toast.error(describeError(error));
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
			toast.error(describeError(error));
		} finally {
			busy = null;
		}
	}

	const host = (url: string) => url.replace(/^https?:\/\//, '');
	const meterTone = (share: number) =>
		share >= 95 ? 'bg-danger' : share >= 85 ? 'bg-warning-solid' : 'bg-accent-9';
</script>

{#if services.isPending}
	<div class="grid gap-3 md:grid-cols-2" aria-busy="true">
		{#each [0, 1] as i (i)}
			<div class="grid gap-4 card p-4">
				<Skeleton class="h-5 w-32" />
				<Skeleton class="h-4 w-56" />
				<Skeleton class="h-4 w-40" />
			</div>
		{/each}
	</div>
{:else if services.isError}
	<QueryError error={services.error} retry={() => services.refetch()} />
{:else if services.data.length === 0}
	<EmptyState title={m.compute_empty({ env: environmentName })} icon={CpuIcon}>
		{#snippet action()}
			<div class="grid justify-items-center gap-2">
				<p class="text-[13px] text-gray-11">{m.compute_empty_command()}</p>
				<div class="flex items-center gap-2 rounded-lg well py-1 pr-1 pl-3">
					<code class="font-mono text-[13px]">oxa deploy --env {environmentName}</code>
					<CopyButton value="oxa deploy --env {environmentName}" variant="ghost" size="icon-sm" />
				</div>
			</div>
		{/snippet}
	</EmptyState>
{:else}
	{#if stale}
		<div
			class="mb-4 flex animate-rise flex-wrap items-center gap-x-4 gap-y-2 rounded-xl border border-warning-line bg-warning-subtle py-2 pr-2 pl-4 text-sm text-warning-text"
			role="status"
		>
			<p class="min-w-0 flex-1">{m.compute_stale()}</p>
			{#if developer}
				<Button
					size="sm"
					variant="outline"
					class="text-foreground"
					disabled={busy !== null}
					onclick={() => restartServices()}
				>
					<RotateCwIcon aria-hidden="true" />
					{m.compute_restart_all()}
				</Button>
			{/if}
		</div>
	{/if}
	<ul class="grid gap-3 md:grid-cols-2" aria-label={m.compute_tab_services()}>
		{#each services.data as service (service.service_id)}
			{@const problem = serviceProblem(service.status_message)}
			{@const used = memoryUsed(service)}
			{@const limit = service.resources.memory_bytes * Math.max(1, service.instances.length)}
			{@const ready = service.instances.filter((one) => one.state === 'running').length}
			<li class="flex min-w-0 flex-col gap-3 card p-4">
				<div class="flex items-center gap-2">
					<h3 class="truncate font-mono text-sm font-semibold">{service.service_name}</h3>
					<span class="rounded-md bg-gray-3 px-1.5 py-0.5 text-[11px] font-medium text-gray-11">
						{KIND[service.kind]()}
					</span>
					<StatusBadge view={serviceStatusView(service.status)} class="ml-auto" />
					{#if developer && service.deployment_id}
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
							</DropdownMenu.Content>
						</DropdownMenu.Root>
					{/if}
				</div>

				{#if problem}
					<p class="text-sm text-danger-text">{problem}</p>
				{/if}

				{#if service.url}
					<div class="flex min-w-0 items-center gap-1">
						<a
							href="https://{host(service.url)}"
							target="_blank"
							rel="noreferrer"
							class="inline-flex min-w-0 items-center gap-1.5 rounded text-[13px] text-foreground underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
						>
							<span class="truncate">{host(service.url)}</span>
							<ExternalLinkIcon class="size-3 shrink-0 text-gray-10" aria-hidden="true" />
							<span class="sr-only">{m.compute_open_site({ host: host(service.url) })}</span>
						</a>
						<CopyButton value={service.url} variant="ghost" size="icon-sm" />
					</div>
				{/if}

				<dl class="mt-auto grid gap-2 text-[13px]">
					{#if service.kind === 'cron'}
						<div class="flex items-center justify-between gap-3">
							<dt class="text-gray-11">{m.compute_schedule()}</dt>
							<dd class="font-mono text-[12.5px]">{service.schedule ?? '–'} UTC</dd>
						</div>
						{#if service.next_run_at}
							<div class="flex items-center justify-between gap-3">
								<dt class="text-gray-11">{m.compute_next_run()}</dt>
								<dd class="tabular-nums">{dateTime(service.next_run_at)}</dd>
							</div>
						{/if}
						{#if service.last_run}
							<div class="flex items-center justify-between gap-3">
								<dt class="text-gray-11">{m.compute_last_run()}</dt>
								<dd class="flex items-center gap-2">
									<StatusBadge view={runView(service.last_run)} />
									{#if service.last_run.started_at}
										<RelativeTime iso={service.last_run.started_at} class="text-gray-11" />
									{/if}
								</dd>
							</div>
						{/if}
					{:else if service.deployment_id}
						{#if used !== null}
							{@const share = percent(used, limit)}
							<!-- dt and dd are the group's own children (a list needs that); the bar sits in the dd. -->
							<div class="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1.5">
								<dt class="text-gray-11">{m.compute_memory()}</dt>
								<dd class="contents">
									<span class="tabular-nums">
										{m.compute_memory_of({ used: bytes(used), limit: bytes(limit) })}
									</span>
									<span
										class="col-span-2 block h-1 overflow-hidden rounded-full bg-gray-4"
										aria-hidden="true"
									>
										<span
											class={cn(
												'block h-full rounded-full transition-[width] duration-500',
												meterTone(share)
											)}
											style:width="{Math.min(100, share)}%"
										></span>
									</span>
								</dd>
							</div>
						{/if}
						<div class="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-gray-11">
							<dt class="sr-only">{m.compute_scale_instances()}</dt>
							<dd>
								{#if service.status === 'sleeping'}
									{m.compute_wakes_on_request()}
								{:else}
									{m.compute_replicas({ ready, wanted: service.replicas })}
								{/if}
							</dd>
							<dd>
								{#if service.status !== 'sleeping'}
									{service.sleep_after_s === null
										? m.compute_never_sleeps()
										: m.compute_sleeps_after({ duration: idleDuration(service.sleep_after_s) })}
								{:else if service.last_request_at}
									<RelativeTime iso={service.last_request_at} />
								{/if}
							</dd>
						</div>
					{/if}
				</dl>
			</li>
		{/each}
	</ul>
{/if}

<ScaleDialog bind:open={scaleOpen} runtime={scaling} />
