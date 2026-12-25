<script lang="ts">
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import type { ResolvedPathname } from '$app/types';
	import Card from '#lib/components/common/Card.svelte';
	import PageHeader from '#lib/components/common/PageHeader.svelte';
	import QueryError from '#lib/components/common/QueryError.svelte';
	import RelativeTime from '#lib/components/common/RelativeTime.svelte';
	import RowsSkeleton from '#lib/components/common/RowsSkeleton.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import StatusBadge from '#lib/features/fleet/StatusBadge.svelte';
	import { statusQuery, type PlatformStatus } from '#lib/features/status/api.js';
	import IncidentDialog from '#lib/features/status/IncidentDialog.svelte';
	import IncidentInspector from '#lib/features/status/IncidentInspector.svelte';
	import { COMPONENT, incidentView, statusView } from '#lib/features/status/labels.js';
	import { formatNumber } from '#lib/i18n/format.js';
	import { m } from '#lib/paraglide/messages.js';
	import { withQuery } from '#lib/routes.js';
	import { createQuery } from '@tanstack/svelte-query';

	// What the public status page shows, and the incidents operators write on it.
	const status = createQuery(() => statusQuery());
	const here = $derived(page.url.pathname as ResolvedPathname);
	const openId = $derived(page.url.searchParams.get('open'));
	const opened = $derived(
		openId === null ? undefined : status.data?.incidents.find((incident) => incident.id === openId)
	);
	const close = () => goto(here, { reset: false });
	let opening = $state(false);

	type Day = PlatformStatus['components'][number]['history'][number];
	const DAY: Record<Day['status'], string> = {
		operational: 'bg-gray-6',
		degraded: 'bg-amber',
		outage: 'bg-red',
		unknown: 'bg-gray-3'
	};
	/** The days that were not fine, in words, for someone who cannot see the strip. */
	const told = (history: Day[]) =>
		m.status_history({
			days: history.length,
			degraded: history.filter((day) => day.status === 'degraded').length,
			outage: history.filter((day) => day.status === 'outage').length
		});
</script>

<PageHeader title={m.nav_status()}>
	{#snippet badge()}
		{#if status.data}<StatusBadge view={statusView(status.data.status)} />{/if}
	{/snippet}
	{#snippet actions()}
		{#if status.data}
			<Button onclick={() => (opening = true)}>{m.status_incident_open()}</Button>
		{/if}
	{/snippet}
</PageHeader>

{#if status.isPending}
	<RowsSkeleton rows={6} columns={3} />
{:else if status.isError}
	<QueryError error={status.error} retry={() => status.refetch()} />
{:else}
	<div class="grid gap-6 text-sm">
		{#if status.data.incidents.length > 0}
			<Card title={m.status_incidents()} count={formatNumber(status.data.incidents.length)} flush>
				<ul class="rows" data-testid="status-incidents">
					{#each status.data.incidents as incident (incident.id)}
						<li class="row flex-wrap gap-y-0.5 py-2">
							<a
								href={withQuery(here, { open: incident.id })}
								data-row
								data-sveltekit-reset="false"
								aria-current={incident.id === openId ? 'true' : undefined}
								class="min-w-0 flex-1 basis-64 truncate rounded-sm font-medium outline-none after:absolute after:inset-0 focus-visible:after:ring-2 focus-visible:after:ring-ring"
							>
								{incident.title}
							</a>
							<StatusBadge view={incidentView(incident.status)} class="sm:w-36" />
							<RelativeTime
								iso={incident.started_at}
								class="ml-auto text-gray-11 sm:w-24 sm:text-right"
							/>
						</li>
					{/each}
				</ul>
			</Card>
		{/if}

		<Card title={m.status_components()} flush>
			<!-- One grid: the days of every part stand under each other, whatever is said beside them. -->
			<ul
				class="rows sm:grid sm:grid-cols-[15.25rem_minmax(0,1fr)_auto] sm:gap-x-4"
				data-testid="status-components"
			>
				{#each status.data.components as component (component.name + (component.region ?? ''))}
					<li class="row flex-wrap gap-y-1.5 py-2.5 sm:col-span-3 sm:grid sm:grid-cols-subgrid">
						<span class="min-w-0 truncate font-medium">
							{COMPONENT[component.name]()}
							{#if component.region}
								<span class="ml-1 font-normal text-gray-11">{component.region}</span>
							{/if}
						</span>
						<span
							role="img"
							aria-label={told(component.history)}
							class="order-last flex h-4 w-full min-w-0 gap-px sm:order-none"
						>
							{#each component.history as day (day.day)}
								<span class={['min-w-0 flex-1 rounded-[1px]', DAY[day.status]]}></span>
							{/each}
						</span>
						<span class="ml-auto flex items-center gap-4">
							{#if component.since}
								<RelativeTime iso={component.since} class="text-gray-11" />
							{/if}
							<StatusBadge
								view={statusView(component.status)}
								compact={component.status === 'operational'}
							/>
						</span>
					</li>
				{/each}
			</ul>
		</Card>
	</div>
{/if}

{#if opened}
	{#key opened.id}
		<IncidentInspector incident={opened} onclose={close} />
	{/key}
{/if}

<IncidentDialog
	bind:open={opening}
	components={status.data?.components.map((component) => component.name) ?? []}
	onopened={(incident) => goto(withQuery(here, { open: incident.id }), { reset: false })}
/>
