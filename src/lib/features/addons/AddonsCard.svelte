<script lang="ts">
	import { queryClient } from '#lib/api/query-client.js';
	import Card from '#lib/components/common/Card.svelte';
	import QueryError from '#lib/components/common/QueryError.svelte';
	import { toastFailure } from '#lib/components/common/failure-toast.js';
	import { consumeQuery } from '#lib/components/common/useQueryFlag.svelte.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import AppCells from '#lib/features/apps/AppCells.svelte';
	import AppLogo from '#lib/features/apps/AppLogo.svelte';
	import { appQuery, appsQuery } from '#lib/features/apps/api.js';
	import { servicesQuery } from '#lib/features/compute/api.js';
	import { serviceStatusView } from '#lib/features/compute/status.js';
	import StatusBadge from '#lib/features/fleet/StatusBadge.svelte';
	import { bytes } from '#lib/features/fleet/units.js';
	import { useShell } from '#lib/features/shell/context.svelte.js';
	import { dateTime, formatNumber } from '#lib/i18n/format.js';
	import { m } from '#lib/paraglide/messages.js';
	import { patient } from '#lib/patient.js';
	import { to } from '#lib/routes.js';
	import { createQuery } from '@tanstack/svelte-query';
	import { recoverAddon, refreshAddons, type Addon } from './api';
	import { addable, memoryOf, otherTitle, servicesOf, stateOf } from './model';
	import { useAddons } from './useAddons.svelte.js';
	import { useWanted } from './useWanted.svelte.js';
	import WantedAddons from './WantedAddons.svelte';

	/**
	 * What was added to an environment from the catalogue, such as Redis, under the services of the
	 * project's own code. As long as there is nothing it shows what can be added. A preview has
	 * what production has: nobody adds to it.
	 */
	let {
		environmentId,
		environmentName,
		production,
		brief = false
	}: {
		environmentId: string;
		environmentName: string;
		production: boolean;
		/** Only what is there, as on an overview. */
		brief?: boolean;
	} = $props();

	const shell = useShell();
	const admin = $derived(shell.can('admin'));
	const may = $derived(production && admin && !brief);
	const addons = useAddons(() => environmentId);
	const present = $derived((addons.data ?? []).filter((one) => one.removed_at === null));
	const removed = $derived((addons.data ?? []).filter((one) => one.removed_at !== null));
	const none = $derived(addons.data?.length === 0);
	const offers = useWanted(() => ({ environmentId, may }));
	const services = createQuery(() => servicesQuery(environmentId));
	const apps = createQuery(() => ({ ...appsQuery(), enabled: may && none }));

	// The dialog loads on first use: most visits only look.
	const loadDialog = patient(() => import('./AddAddonDialog.svelte'), true);
	let wanted = $state(false);
	let adding = $state(false);
	let slug = $state<string | null>(null);
	function add(which: string | null) {
		slug = which;
		wanted = true;
		adding = true;
	}
	// From the store: `?add=redis`.
	consumeQuery('add', (which) => {
		if (!may) return false;
		add(which);
		return true;
	});

	let recovering = $state<string | null>(null);
	async function recover(addon: Addon) {
		recovering = addon.id;
		try {
			await recoverAddon(addon.id);
			await refreshAddons(environmentId);
		} catch (error) {
			toastFailure(error);
		} finally {
			recovering = null;
		}
	}
</script>

{#if addons.isError}
	<Card title={m.addons_title()}>
		<QueryError error={addons.error} retry={() => addons.refetch()} />
	</Card>
{:else if none && may}
	<Card title={m.addons_title()} flush>
		{#if offers.list.length > 0}
			<ul class="rows border-b border-line"><WantedAddons wanted={offers.list} onadd={add} /></ul>
		{/if}
		{#if apps.isError}
			<div class="p-5"><QueryError error={apps.error} retry={() => apps.refetch()} /></div>
		{:else}
			<div class="overflow-hidden rounded-b-lg" data-testid="apps">
				<AppCells
					apps={apps.data && addable(apps.data)}
					onintent={(app) => {
						void loadDialog();
						void queryClient.prefetchQuery(appQuery(app.slug));
					}}
					onpick={(app) => add(app.slug)}
				/>
			</div>
		{/if}
	</Card>
{:else if present.length + removed.length > 0}
	<Card
		title={m.addons_title()}
		count={present.length > 0 ? formatNumber(present.length) : undefined}
		flush
	>
		{#snippet actions()}
			{#if may}
				<Button
					size="sm"
					variant="outline"
					onpointerenter={loadDialog}
					onfocus={loadDialog}
					onclick={() => add(null)}
				>
					{m.action_add()}
				</Button>
			{/if}
		{/snippet}
		<ul class="rows" aria-label={m.addons_title()} data-testid="addons">
			{#each present as addon (addon.id)}
				{@const own = servicesOf(services.data, addon)}
				{@const status = stateOf(addon, own)}
				{@const memory = memoryOf(own)}
				<li class="row relative min-h-14 gap-3 py-2 text-[13px] hover:bg-gray-2">
					<AppLogo name={addon.title} src={addon.logo_url} class="size-8 p-1" />
					<div class="min-w-0 flex-1">
						<p class="flex min-w-0 items-baseline gap-2">
							<a
								href={to.addon(
									shell.workspace!.slug,
									shell.project!.id,
									environmentName,
									addon.name
								)}
								class="truncate font-mono text-sm font-medium outline-none after:absolute after:inset-0 focus-visible:after:ring-2 focus-visible:after:ring-ring focus-visible:after:ring-inset"
							>
								{addon.name}
							</a>
							{#if otherTitle(addon)}
								<span class="truncate text-gray-11">{otherTitle(addon)}</span>
							{/if}
						</p>
						<p class="truncate font-mono text-xs text-gray-11">
							{[...addon.variables, ...addon.names].map((one) => one.key).join(', ')}
						</p>
					</div>
					{#if memory !== null}
						<span class="hidden shrink-0 text-gray-11 tabular-nums sm:block">
							<span class="sr-only">{m.compute_memory()}</span>
							{bytes(memory)}
						</span>
					{/if}
					<span class="flex shrink-0 sm:w-24">
						{#if status}<StatusBadge pill view={serviceStatusView({ status })} />{/if}
					</span>
				</li>
			{/each}
			{#each removed as addon (addon.id)}
				<li class="row min-h-14 gap-3 py-2 text-[13px]" data-testid="addon-removed">
					<AppLogo name={addon.title} src={addon.logo_url} class="size-8 p-1" />
					<div class="min-w-0 flex-1">
						<p class="truncate font-mono text-sm text-gray-11">{addon.name}</p>
						{#if addon.purge_at}
							<p class="text-gray-11">{m.addon_purged({ at: dateTime(addon.purge_at) })}</p>
						{/if}
					</div>
					{#if admin}
						<Button
							size="sm"
							variant="outline"
							disabled={recovering !== null}
							aria-label="{m.addon_recover()}: {addon.name}"
							onclick={() => recover(addon)}
						>
							{m.addon_recover()}
						</Button>
					{/if}
				</li>
			{/each}
			<WantedAddons wanted={offers.list} onadd={add} />
		</ul>
	</Card>
{/if}

{#if wanted}
	{#await loadDialog() then { default: AddAddonDialog }}
		<AddAddonDialog bind:open={adding} bind:slug {environmentId} />
	{/await}
{/if}
