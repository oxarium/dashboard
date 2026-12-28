<script lang="ts">
	import { queryClient } from '#lib/api/query-client.js';
	import Card from '#lib/components/common/Card.svelte';
	import RowsSkeleton from '#lib/components/common/RowsSkeleton.svelte';
	import { computeKeys, servicesQuery, type ServiceRuntime } from '#lib/features/compute/api.js';
	import {
		KIND,
		memoryLimit,
		memoryUsed,
		serviceStatusView
	} from '#lib/features/compute/status.js';
	import StaleServices from '#lib/features/compute/StaleServices.svelte';
	import { useWanted } from '#lib/features/addons/useWanted.svelte.js';
	import WantedAddons from '#lib/features/addons/WantedAddons.svelte';
	import StatusBadge from '#lib/features/fleet/StatusBadge.svelte';
	import { bytes, cores, percent } from '#lib/features/fleet/units.js';
	import { useShell } from '#lib/features/shell/context.svelte.js';
	import { formatNumber } from '#lib/i18n/format.js';
	import { m } from '#lib/paraglide/messages.js';
	import { to, withQuery } from '#lib/routes.js';
	import type { ResolvedPathname } from '$app/types';
	import { createQuery } from '@tanstack/svelte-query';

	/**
	 * Every service of the environment on one row: name, state in a word, and what it uses of
	 * its CPU and memory now, the memory as a bar against its limit. In a narrow column the name
	 * and the state stay. A row opens Compute. What the code works with besides stands at the end,
	 * to be added.
	 */
	let {
		environmentId,
		environmentName,
		release,
		first = false,
		compute,
		more
	}: {
		environmentId: string;
		environmentName: string;
		/** The deployment that serves (`null`: none yet, absent: not known): a new one asks again. */
		release?: string | null;
		/** Nothing is live yet, and the first build's own card says how far it is: only what runs already is listed. */
		first?: boolean;
		/** Where a row leads. */
		compute: ResolvedPathname;
		/** A link in the title row, to the full list. */
		more?: string;
	} = $props();
	const LINK =
		'rounded-sm text-[13px] text-gray-11 underline-offset-4 outline-none hover:text-foreground hover:underline focus-visible:ring-2 focus-visible:ring-ring';

	const shell = useShell();
	const services = createQuery(() => servicesQuery(environmentId));
	const listed = $derived(
		(services.data ?? []).filter((service) => !first || service.status !== 'not_deployed')
	);
	/** What was added to the project has a page of its own, the others a list. */
	const pageOf = (service: ServiceRuntime): ResolvedPathname =>
		service.addon && shell.workspace && shell.project
			? to.addon(shell.workspace.slug, shell.project.id, environmentName, service.addon.name)
			: compute;
	const offers = useWanted(() => ({
		environmentId,
		may:
			shell.has('addons') &&
			shell.can('admin') &&
			!shell.project?.app &&
			shell.environments.find((one) => one.id === environmentId)?.kind === 'production'
	}));
	const add = (slug: string) =>
		withQuery(to.compute(shell.workspace!.slug, shell.project!.id, environmentName, 'services'), {
			add: slug
		});

	// A service that never ran is not asked about by itself: the project's summary, which is while a
	// deployment is on its way, says when it is live.
	let known: { environmentId: string; release: string | null } | undefined;
	$effect(() => {
		if (release === undefined) return;
		if (known?.environmentId === environmentId && known.release !== release)
			void queryClient.invalidateQueries({ queryKey: computeKeys.services(environmentId) });
		known = { environmentId, release };
	});

	function cpuUsed(service: ServiceRuntime): number | null {
		const reported = service.instances.filter((one) => one.cpu_millis != null);
		if (reported.length === 0) return null;
		return reported.reduce((sum, one) => sum + (one.cpu_millis ?? 0), 0);
	}
</script>

{#if services.isPending && !first}
	<Card title={m.compute_tab_services()} flush>
		<div class="px-5"><RowsSkeleton rows={3} /></div>
	</Card>
{:else if listed.length > 0}
	<Card title={m.compute_tab_services()} count={formatNumber(listed.length)} flush>
		{#snippet actions()}
			{#if more}<a href={compute} class={LINK}>{more}</a>{/if}
		{/snippet}
		<StaleServices {environmentId} {environmentName} services={listed} />
		<ul
			class="rows @container"
			aria-label={m.compute_tab_services()}
			data-testid="today-services-list"
		>
			{#each listed as service (service.service_id)}
				{@const memory = memoryUsed(service)}
				{@const limit = memoryLimit(service)}
				{@const cpu = cpuUsed(service)}
				{@const ready = service.instances.filter((one) => one.state === 'running').length}
				<li class="row min-h-11 text-[13px]">
					<a
						href={pageOf(service)}
						data-row
						class="flex min-w-0 flex-1 items-baseline gap-2 self-stretch py-2.5 outline-none focus-visible:underline focus-visible:underline-offset-4 @md:w-48 @md:flex-none"
					>
						<span class="truncate font-mono text-sm font-medium">{service.service_name}</span>
						<span class="text-gray-11">
							{service.addon ? m.addon_one() : KIND[service.kind]()}
						</span>
					</a>
					<span class="hidden w-20 shrink-0 text-right text-gray-11 tabular-nums @md:block">
						{#if cpu !== null}<span class="sr-only">{m.compute_scale_cpu()}</span>{cores(cpu)}{/if}
					</span>
					<span class="hidden min-w-0 flex-1 items-center gap-2 @md:flex">
						{#if memory !== null}
							<span class="sr-only">{m.compute_memory()}</span>
							{#if limit !== null}
								<span class="h-1 flex-1 overflow-hidden rounded-full bg-gray-4" aria-hidden="true">
									<span
										class="block h-full rounded-full bg-accent-9"
										style:width="{Math.max(1, Math.min(100, percent(memory, limit)))}%"
									></span>
								</span>
							{/if}
							<span class="ml-auto w-16 text-right text-gray-11 tabular-nums">{bytes(memory)}</span>
						{/if}
					</span>
					<!-- How far it is scaled: a cron job runs on its schedule, so it has no count, and neither
					has what is done. -->
					<span class="hidden w-16 shrink-0 text-right text-gray-11 tabular-nums @xl:block">
						{#if service.kind !== 'cron' && !service.ended}
							<span class="sr-only">{m.compute_scale_instances()}</span>
							{m.compute_replicas({ ready, wanted: service.replicas })}
						{/if}
					</span>
					<span class="flex shrink-0 justify-end">
						<StatusBadge pill view={serviceStatusView(service)} />
					</span>
				</li>
			{/each}
			<WantedAddons wanted={offers.list} href={add} />
		</ul>
	</Card>
{/if}
