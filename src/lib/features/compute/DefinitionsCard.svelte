<script lang="ts">
	import Card from '#lib/components/common/Card.svelte';
	import { patient } from '#lib/patient.js';
	import { notOnServer } from '#lib/api/errors.js';
	import { queryClient } from '#lib/api/query-client.js';
	import QueryError from '#lib/components/common/QueryError.svelte';
	import TypeToConfirm from '#lib/components/common/TypeToConfirm.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Skeleton } from '#lib/components/ui/skeleton/index.js';
	import { useShell } from '#lib/features/shell/context.svelte.js';
	import { m } from '#lib/paraglide/messages.js';
	import Trash2Icon from '@lucide/svelte/icons/trash-2';
	import { createQuery } from '@tanstack/svelte-query';
	import { toast } from 'svelte-sonner';
	import {
		definitionKeys,
		definitionsQuery,
		deleteDefinition,
		type DefinitionKind,
		type ServiceDefinition
	} from './definitions-api';

	/** What the project builds and runs: one row per service definition. */
	let { projectId }: { projectId: string } = $props();

	const shell = useShell();
	const developer = $derived(shell.can('developer'));
	const admin = $derived(shell.can('admin'));
	const definitions = createQuery(() => definitionsQuery(projectId));

	const KIND: Record<DefinitionKind, () => string> = {
		web: m.compute_kind_web,
		api: m.compute_kind_api,
		worker: m.compute_kind_worker,
		cron: m.compute_kind_cron
	};

	// The dialog loads on first use: most visits only read the list.
	let editing = $state<ServiceDefinition | null>(null);
	let dialogOpen = $state(false);
	let dialogWanted = $state(false);
	const loadDialog = patient(() => import('./DefinitionDialog.svelte'), true);
	function edit(target: ServiceDefinition | null) {
		editing = target;
		dialogWanted = true;
		dialogOpen = true;
	}

	let removing = $state<ServiceDefinition | null>(null);
	let removeOpen = $state(false);
	async function remove(typed: string) {
		const target = removing;
		if (!target) return;
		await deleteDefinition(target.id, typed);
		queryClient.setQueryData<ServiceDefinition[]>(definitionKeys.list(projectId), (list) =>
			list?.filter((d) => d.id !== target.id)
		);
		void queryClient.invalidateQueries({ queryKey: definitionKeys.found(projectId) });
		toast.success(m.definitions_deleted({ name: target.name }));
	}

	/** One line of what matters: how it is built, where it lives, when it runs. */
	function summary(definition: ServiceDefinition): string {
		const { builder, schedule } = definition.config;
		return [
			builder && builder !== 'auto' ? builder : m.definitions_builder_auto(),
			definition.root === '.' ? null : definition.root,
			schedule ?? null
		]
			.filter((part) => part !== null)
			.join(', ');
	}
</script>

<!-- Nothing to define on a server whose compute is not set up. -->
{#if !notOnServer(definitions.error)}
	<Card title={m.definitions_title()} flush>
		{#snippet actions()}
			{#if developer}
				<Button
					variant="outline"
					size="sm"
					onpointerenter={loadDialog}
					onfocus={loadDialog}
					onclick={() => edit(null)}
				>
					{m.definitions_add()}
				</Button>
			{/if}
		{/snippet}
		<div class="px-4 [&>*:first-child]:border-t-0 [&>ul>li:first-child]:border-t-0">
			{#if definitions.isPending}
				<div class="border-t border-line py-4" aria-busy="true"><Skeleton class="h-6" /></div>
			{:else if definitions.isError}
				<div class="border-t border-line py-5">
					<QueryError error={definitions.error} retry={() => definitions.refetch()} />
				</div>
			{:else if definitions.data.length === 0}
				<p class="border-t border-line py-4 text-sm text-gray-11">{m.definitions_empty()}</p>
			{:else}
				<ul aria-label={m.definitions_title()}>
					{#each definitions.data as definition (definition.id)}
						<li class="flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-line py-2.5">
							<div class="grid min-w-0 flex-1 leading-tight">
								<span class="flex items-center gap-2">
									<span class="truncate font-mono text-[13px] font-medium">{definition.name}</span>
									<span class="text-[13px] text-gray-11">
										{KIND[definition.kind]()}
									</span>
								</span>
								<span class="truncate font-mono text-[12.5px] text-gray-11">
									{summary(definition)}
								</span>
							</div>
							{#if developer}
								<div class="flex items-center gap-1">
									<Button
										variant="outline"
										size="sm"
										aria-label="{m.action_edit()} {definition.name}"
										onpointerenter={loadDialog}
										onfocus={loadDialog}
										onclick={() => edit(definition)}
									>
										{m.action_edit()}
									</Button>
									{#if admin}
										<Button
											variant="ghost"
											size="icon-sm"
											aria-label="{m.action_delete()} {definition.name}"
											onclick={() => {
												removing = definition;
												removeOpen = true;
											}}
										>
											<Trash2Icon aria-hidden="true" />
										</Button>
									{/if}
								</div>
							{/if}
						</li>
					{/each}
				</ul>
			{/if}
		</div>
	</Card>
{/if}

{#if dialogWanted && developer}
	{#await loadDialog() then { default: DefinitionDialog }}
		<DefinitionDialog bind:open={dialogOpen} {projectId} {editing} />
	{/await}
{/if}
{#if removing}
	<TypeToConfirm
		bind:open={removeOpen}
		title={m.definitions_delete_title({ name: removing.name })}
		description={m.definitions_delete_body()}
		name={removing.name}
		confirmLabel={m.definitions_delete_action()}
		onConfirm={remove}
	/>
{/if}
