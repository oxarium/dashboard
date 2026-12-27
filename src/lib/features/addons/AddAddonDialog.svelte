<script lang="ts">
	import { queryClient } from '#lib/api/query-client.js';
	import QueryError from '#lib/components/common/QueryError.svelte';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import AppCells from '#lib/features/apps/AppCells.svelte';
	import { appQuery, appsQuery } from '#lib/features/apps/api.js';
	import { m } from '#lib/paraglide/messages.js';
	import { createQuery } from '@tanstack/svelte-query';
	import AddAddonForm from './AddAddonForm.svelte';
	import type { Addon } from './api';
	import { addable } from './model';

	/** Adds something to an environment: first what, unless that is known (`slug`), then how. */
	let {
		open = $bindable(false),
		slug = $bindable(null),
		environmentId,
		onadded
	}: {
		open?: boolean;
		slug?: string | null;
		environmentId: string;
		onadded?: (addon: Addon) => unknown;
	} = $props();

	const apps = createQuery(() => ({ ...appsQuery(), enabled: open && slug === null }));
</script>

<Dialog.Root bind:open>
	<Dialog.Content class={slug === null ? 'sm:max-w-3xl' : 'sm:max-w-md'}>
		{#if slug !== null}
			{#key slug}
				<AddAddonForm
					{environmentId}
					{slug}
					onadded={(addon) => {
						open = false;
						onadded?.(addon);
					}}
				/>
			{/key}
		{:else}
			<Dialog.Header><Dialog.Title>{m.addon_pick()}</Dialog.Title></Dialog.Header>
			{#if apps.isError}
				<QueryError error={apps.error} retry={() => apps.refetch()} />
			{:else}
				<div
					class="-mx-5 -mb-5 overflow-hidden rounded-b-2xl border-t border-line"
					data-testid="apps"
				>
					<AppCells
						apps={apps.data && addable(apps.data)}
						onintent={(app) => void queryClient.prefetchQuery(appQuery(app.slug))}
						onpick={(app) => (slug = app.slug)}
					/>
				</div>
			{/if}
		{/if}
	</Dialog.Content>
</Dialog.Root>
