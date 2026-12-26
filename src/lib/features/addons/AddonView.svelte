<script lang="ts">
	import { goto } from '$app/navigation';
	import EmptyState from '#lib/components/common/EmptyState.svelte';
	import ItemHeader from '#lib/components/common/ItemHeader.svelte';
	import QueryError from '#lib/components/common/QueryError.svelte';
	import RowsSkeleton from '#lib/components/common/RowsSkeleton.svelte';
	import { toastFailure } from '#lib/components/common/failure-toast.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import BackupsView from '#lib/features/apps/BackupsView.svelte';
	import { servicesQuery } from '#lib/features/compute/api.js';
	import { useShell } from '#lib/features/shell/context.svelte.js';
	import { dateTime } from '#lib/i18n/format.js';
	import { m } from '#lib/paraglide/messages.js';
	import { to } from '#lib/routes.js';
	import { createQuery } from '@tanstack/svelte-query';
	import AddonDetail from './AddonDetail.svelte';
	import { addonDisks, recoverAddon, refreshAddons, type Addon } from './api';
	import { named, servicesOf } from './model';
	import { useAddons } from './useAddons.svelte.js';

	/** The page of one add-on, or of its backups: found by its name in the environment. */
	let {
		environmentId,
		environmentName,
		production,
		name,
		part = 'overview'
	}: {
		environmentId: string;
		environmentName: string;
		production: boolean;
		name: string;
		part?: 'overview' | 'backups';
	} = $props();

	const shell = useShell();
	const at = $derived([shell.workspace!.slug, shell.project!.id, environmentName] as const);
	const list = $derived(to.compute(...at, 'services'));
	const addons = useAddons(() => environmentId);
	const addon = $derived(named(addons.data, name));
	const services = createQuery(() => ({
		...servicesQuery(environmentId),
		enabled: part === 'backups'
	}));

	let recovering = $state(false);
	async function recover(one: Addon) {
		recovering = true;
		try {
			const back = await recoverAddon(one.id);
			await refreshAddons(environmentId);
			// Somebody may have taken its name meanwhile.
			if (back.name !== name) await goto(to.addon(...at, back.name), { replace: true });
		} catch (error) {
			toastFailure(error);
		} finally {
			recovering = false;
		}
	}
</script>

{#if addon && !addon.removed_at}
	{#key addon.id}
		{#if part === 'backups'}
			<BackupsView
				holder={addonDisks(addon.id)}
				name={addon.name}
				{production}
				services={servicesOf(services.data, addon)}
				serving={addon.deployment_id}
				back={{ href: to.addon(...at, addon.name), label: addon.name }}
				mayStart={shell.can(production ? 'admin' : 'developer')}
				refresh={() => refreshAddons(environmentId)}
			/>
		{:else}
			<AddonDetail {addon} {environmentName} {production} />
		{/if}
	{/key}
{:else}
	<ItemHeader title={name} back={{ href: list, label: m.compute_tab_services() }} />
	{#if addons.isPending}
		<RowsSkeleton rows={4} />
	{:else if addons.isError}
		<QueryError error={addons.error} retry={() => addons.refetch()} />
	{:else if addon?.purge_at}
		<EmptyState
			title={m.addon_removed()}
			note={m.addon_purged({ at: dateTime(addon.purge_at) })}
			icon="container"
		>
			{#snippet action()}
				{#if shell.can('admin')}
					<Button variant="outline" disabled={recovering} onclick={() => recover(addon)}>
						{m.addon_recover()}
					</Button>
				{/if}
			{/snippet}
		</EmptyState>
	{:else}
		<EmptyState title={m.error_not_found()} icon="container">
			{#snippet action()}
				<Button variant="outline" href={list}>{m.compute_tab_services()}</Button>
			{/snippet}
		</EmptyState>
	{/if}
{/if}
