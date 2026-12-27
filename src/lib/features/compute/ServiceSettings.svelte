<script lang="ts">
	import { toastFailure } from '#lib/components/common/failure-toast.js';
	import { patient } from '#lib/patient.js';
	import { createQuery } from '@tanstack/svelte-query';
	import { definitionsQuery } from './definitions-api';

	/** The settings of a service, opened from where it runs: the same dialog as in the project's. */
	let {
		open = $bindable(false),
		projectId,
		name
	}: { open?: boolean; projectId: string; name: string } = $props();

	const load = patient(() => import('./DefinitionDialog.svelte'), true);
	const definitions = createQuery(() => ({ ...definitionsQuery(projectId), enabled: open }));
	const editing = $derived(definitions.data?.find((one) => one.name === name) ?? null);
	$effect(() => {
		if (!open || !definitions.isError) return;
		toastFailure(definitions.error);
		open = false;
	});
</script>

{#if editing}
	{#await load() then { default: DefinitionDialog }}
		<DefinitionDialog bind:open {projectId} {editing} />
	{/await}
{/if}
