<script lang="ts">
	import { goto } from '$app/navigation';
	import Card from '#lib/components/common/Card.svelte';
	import ConfirmDialog from '#lib/components/common/ConfirmDialog.svelte';
	import ItemHeader from '#lib/components/common/ItemHeader.svelte';
	import RelativeTime from '#lib/components/common/RelativeTime.svelte';
	import TypeToConfirm from '#lib/components/common/TypeToConfirm.svelte';
	import { toastFailure } from '#lib/components/common/failure-toast.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import AppLogo from '#lib/features/apps/AppLogo.svelte';
	import LifeRows from '#lib/features/apps/LifeRows.svelte';
	import { useLife } from '#lib/features/apps/life.svelte.js';
	import { deploymentQuery, restart, servicesQuery } from '#lib/features/compute/api.js';
	import {
		deploymentFailure,
		hasTerminal,
		imagesText,
		serviceStatusView
	} from '#lib/features/compute/status.js';
	import StatusBadge from '#lib/features/fleet/StatusBadge.svelte';
	import { bytes } from '#lib/features/fleet/units.js';
	import { useShell } from '#lib/features/shell/context.svelte.js';
	import { m } from '#lib/paraglide/messages.js';
	import { to, withQuery } from '#lib/routes.js';
	import { createQuery } from '@tanstack/svelte-query';
	import AddonSettings from './AddonSettings.svelte';
	import AddonVariables from './AddonVariables.svelte';
	import { addonDisks, refreshAddons, removeAddon, type Addon } from './api';
	import { memoryOf, servicesOf, stateOf } from './model';

	/**
	 * One add-on of an environment: what the project gets from it leads, then its settings; beside
	 * them what it does besides serving, what it takes and keeps, and last its end.
	 */
	let {
		addon,
		environmentName,
		production
	}: { addon: Addon; environmentName: string; production: boolean } = $props();

	type Failure = Parameters<typeof deploymentFailure>[0];
	const shell = useShell();
	const ws = $derived(shell.workspace!);
	const project = $derived(shell.project!);
	const admin = $derived(shell.can('admin'));
	const developer = $derived(shell.can('developer'));
	/** Changing what production runs is for admins. */
	const may = $derived(shell.can(production ? 'admin' : 'developer'));

	const services = createQuery(() => servicesQuery(addon.environment_id));
	const own = $derived(servicesOf(services.data, addon));
	const first = $derived(own?.[0]);
	const live = $derived(addon.deployment_id !== null);
	const status = $derived(stateOf(addon, own));
	const memory = $derived(memoryOf(own));

	const refresh = () => refreshAddons(addon.environment_id);
	const holder = $derived(addonDisks(addon.id));
	const life = useLife(() => ({
		holder,
		live,
		latest: addon.latest_deployment,
		services: own,
		refresh
	}));
	const failed = $derived(
		addon.latest_deployment?.status === 'failed' && !life.unsaved && !life.coming
			? (deploymentFailure(addon.latest_deployment.status_message as Failure, shell.cloud) ??
					m.error_unknown())
			: null
	);
	// Its first start says how far its images are.
	const beginning = createQuery(() => ({
		...deploymentQuery(addon.latest_deployment?.id ?? ''),
		enabled: !live && addon.latest_deployment !== null
	}));

	const compute = (tab: string) => to.compute(ws.slug, project.id, environmentName, tab);
	const backups = $derived(to.addonBackups(ws.slug, project.id, environmentName, addon.name));

	let busy = $state(false);
	async function act(run: () => Promise<unknown>) {
		busy = true;
		try {
			await run();
			await refresh();
		} catch (error) {
			toastFailure(error);
		} finally {
			busy = false;
		}
	}
	let updating = $state(false);
	let removing = $state(false);
	async function remove(typed: string) {
		await removeAddon(addon.id, typed);
		await refresh();
		await goto(compute('services'));
	}

	const TERM = 'text-[13px] leading-5 text-gray-11';
</script>

<ItemHeader
	title={addon.name}
	back={{ href: compute('services'), label: m.compute_tab_services() }}
>
	{#snippet mark()}
		<AppLogo name={addon.title} src={addon.logo_url} class="size-12 rounded-lg p-2" />
	{/snippet}
	{#snippet meta()}
		{#if status}<StatusBadge view={serviceStatusView({ status })} />{/if}
	{/snippet}
	{#snippet actions()}
		{#if developer && first}
			{#if shell.has('logs') || shell.cloud}
				<Button
					variant="outline"
					href={withQuery(compute('logs'), { service: first.service_name })}
				>
					{m.compute_tab_logs()}
				</Button>
			{/if}
			{#if may && hasTerminal(first)}
				<Button
					variant="outline"
					href={withQuery(compute('terminal'), { service: first.service_name })}
				>
					{m.compute_tab_terminal()}
				</Button>
			{/if}
			{#if live}
				<Button
					variant="outline"
					disabled={busy || life.coming !== null}
					onclick={() =>
						act(() =>
							restart(
								addon.environment_id,
								addon.services.map((one) => one.service_id)
							)
						)}
				>
					{m.compute_restart()}
				</Button>
			{/if}
		{/if}
	{/snippet}
</ItemHeader>

<!-- One column below 1100 px: the columns dissolve, what it does comes first, its end last. -->
<div class="grid items-start gap-6 min-[1100px]:grid-cols-[minmax(0,3fr)_minmax(20rem,2fr)]">
	<div class="grid min-w-0 gap-6 max-[1099px]:contents">
		<AddonVariables {addon} {may} {admin} />
		{#if own && own.length > 1}
			<Card title={m.compute_tab_services()} flush>
				<ul class="rows">
					{#each own as service (service.service_id)}
						<li class="row min-h-11 gap-3 text-[13px]">
							<span class="min-w-0 flex-1 truncate font-mono">{service.service_name}</span>
							<StatusBadge pill view={serviceStatusView(service)} />
						</li>
					{/each}
				</ul>
			</Card>
		{/if}
		{#if may}<AddonSettings {addon} busy={life.coming !== null} />{/if}
	</div>

	<div class="grid min-w-0 gap-6 max-[1099px]:contents">
		<Card title={addon.title} flush class="max-[1099px]:order-first">
			{#snippet actions()}
				{#if live && may && addon.update && !life.coming && !life.lost && !life.restoring}
					<Button size="sm" variant="outline" onclick={() => (updating = true)}>
						{m.apps_update()}
					</Button>
				{/if}
			{/snippet}
			{#if live}
				<LifeRows
					{life}
					{holder}
					name={addon.name}
					{backups}
					mayStart={may}
					mayRestore={admin}
					onchange={refresh}
				/>
			{:else if !failed}
				<p
					class="flex min-h-12 flex-wrap items-center gap-x-3 px-5 py-2.5 text-sm"
					data-testid="addon-starting"
					aria-live="polite"
				>
					<StatusBadge view={serviceStatusView({ status: 'starting' })} />
					{#if beginning.data?.awaited_images}
						<span class="text-gray-11 tabular-nums">
							{imagesText(beginning.data.awaited_images)}
						</span>
					{/if}
				</p>
			{/if}
			{#if failed}
				<div
					class="flex min-h-12 flex-wrap items-center gap-x-3 gap-y-2 px-5 py-2.5 text-sm not-last:border-b not-last:border-line"
					role="alert"
				>
					<p class="min-w-0 flex-1 basis-56 text-danger-text">{failed}</p>
					{#if may}
						<Button
							size="sm"
							variant="outline"
							disabled={busy}
							onclick={() => act(() => life.update())}
						>
							{m.action_retry()}
						</Button>
					{/if}
				</div>
			{/if}
			{#if live}
				<dl
					class="grid grid-cols-[7.5rem_minmax(0,1fr)] items-center gap-x-4 gap-y-2.5 px-5 py-4 text-sm"
					data-testid="addon-facts"
				>
					{#if memory !== null}
						<dt class={TERM}>{m.compute_memory()}</dt>
						<dd class="tabular-nums">{bytes(memory)}</dd>
					{/if}
					{#each addon.volumes as volume, i (volume.id)}
						<dt class={TERM}>{i === 0 ? m.apps_disks() : ''}</dt>
						<dd class="flex min-w-0 flex-wrap items-center gap-x-2">
							<span class="truncate">{volume.name}</span>
							{#if volume.bytes_used !== null}
								<span class="text-gray-11 tabular-nums">{bytes(volume.bytes_used)}</span>
							{/if}
						</dd>
					{/each}
					{#if life.backups && addon.volumes.length > 0}
						<dt class={TERM}>{m.nav_backups()}</dt>
						<dd class="flex min-w-0 flex-wrap items-center gap-x-2" data-testid="app-backed-up">
							<Button variant="link" href={backups}>
								{#if life.good}
									<RelativeTime iso={life.good.moment ?? life.good.created_at} />
								{:else if life.backups.reason === 'no_storage'}
									{m.backup_state_off()}
								{:else}
									{m.app_backup_none()}
								{/if}
							</Button>
							{#if life.trouble}<span class="text-danger-text">{life.trouble}</span>{/if}
						</dd>
					{/if}
				</dl>
			{/if}
		</Card>
		{#if admin}
			<Card title={m.addon_remove()} danger>
				<div class="flex flex-wrap items-center gap-4">
					<p class="min-w-0 flex-1 basis-56 text-sm text-gray-11">{m.addon_remove_text()}</p>
					<Button variant="destructive" onclick={() => (removing = true)}>
						{m.addon_remove()}
					</Button>
				</div>
			</Card>
		{/if}
	</div>
</div>

<ConfirmDialog
	bind:open={updating}
	tone="default"
	title={m.apps_update_title({ name: addon.name })}
	description={m.apps_update_text()}
	confirmLabel={m.apps_update()}
	onConfirm={() => life.update()}
/>
<TypeToConfirm
	bind:open={removing}
	title={m.addon_remove_title({ name: addon.name })}
	description={m.addon_remove_text()}
	name={addon.name}
	confirmLabel={m.addon_remove()}
	onConfirm={remove}
/>
