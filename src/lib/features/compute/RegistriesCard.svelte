<script lang="ts">
	import { notOnServer } from '#lib/api/errors.js';
	import { queryClient } from '#lib/api/query-client.js';
	import ConfirmDialog from '#lib/components/common/ConfirmDialog.svelte';
	import QueryError from '#lib/components/common/QueryError.svelte';
	import RelativeTime from '#lib/components/common/RelativeTime.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Skeleton } from '#lib/components/ui/skeleton/index.js';
	import { useShell } from '#lib/features/shell/context.svelte.js';
	import { m } from '#lib/paraglide/messages.js';
	import Trash2Icon from '@lucide/svelte/icons/trash-2';
	import { createQuery } from '@tanstack/svelte-query';
	import { toast } from 'svelte-sonner';
	import RegistryDialog from './RegistryDialog.svelte';
	import {
		deleteRegistryCredential,
		deployKeys,
		registriesQuery,
		type RegistryCredential
	} from './deploys-api';

	/** Sign-ins for private image registries. Passwords are write-only: replace, never read. */
	let { projectId }: { projectId: string } = $props();

	const shell = useShell();
	const admin = $derived(shell.can('admin'));
	const offered = $derived(shell.has('registries'));
	const registries = createQuery(() => ({ ...registriesQuery(projectId), enabled: offered }));

	let editing = $state(false);
	let replacing = $state<RegistryCredential | null>(null);
	function edit(target: RegistryCredential | null) {
		replacing = target;
		editing = true;
	}

	let removing = $state<RegistryCredential | null>(null);
	let removeOpen = $state(false);
	async function remove() {
		const target = removing;
		if (!target) return;
		await deleteRegistryCredential(projectId, target.host);
		queryClient.setQueryData<RegistryCredential[]>(deployKeys.registries(projectId), (list) =>
			list?.filter((r) => r.host !== target.host)
		);
		toast.success(m.registries_removed({ host: target.host }));
	}
</script>

<!-- Nothing to set up on a server without this part. -->
{#if offered && !notOnServer(registries.error)}
	<section class="card" aria-labelledby="project-registries">
		<div class="flex items-center gap-3 px-5 pt-4 pb-3">
			<h2 id="project-registries" class="flex-1 text-base font-semibold">
				{m.registries_title()}
			</h2>
			{#if admin}
				<Button variant="outline" size="sm" onclick={() => edit(null)}>{m.registries_add()}</Button>
			{/if}
		</div>
		{#if registries.isPending}
			<div class="border-t border-line px-5 py-4" aria-busy="true"><Skeleton class="h-6" /></div>
		{:else if registries.isError}
			<div class="border-t border-line p-5">
				<QueryError error={registries.error} retry={() => registries.refetch()} />
			</div>
		{:else if registries.data.length === 0}
			<p class="border-t border-line px-5 py-4 text-sm text-gray-11">{m.registries_empty()}</p>
		{:else}
			<ul aria-labelledby="project-registries">
				{#each registries.data as registry (registry.host)}
					<li class="flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-line px-5 py-2.5">
						<div class="grid min-w-0 flex-1 leading-tight">
							<span class="truncate font-mono text-[13px] font-medium">{registry.host}</span>
							<span class="truncate text-[13px] text-gray-11">{registry.username}</span>
						</div>
						<RelativeTime iso={registry.updated_at} class="text-[13px] text-gray-11" />
						{#if admin}
							<div class="flex items-center gap-1">
								<Button variant="outline" size="sm" onclick={() => edit(registry)}>
									{m.registries_replace()}
								</Button>
								<Button
									variant="ghost"
									size="icon-sm"
									aria-label="{m.action_remove()} {registry.host}"
									onclick={() => {
										removing = registry;
										removeOpen = true;
									}}
								>
									<Trash2Icon aria-hidden="true" />
								</Button>
							</div>
						{/if}
					</li>
				{/each}
			</ul>
		{/if}
	</section>
{/if}

{#if admin}
	<RegistryDialog bind:open={editing} {projectId} {replacing} />
{/if}
{#if removing}
	<ConfirmDialog
		bind:open={removeOpen}
		title={m.registries_remove_title({ host: removing.host })}
		description={m.registries_remove_body()}
		confirmLabel={m.action_remove()}
		onConfirm={remove}
	/>
{/if}
