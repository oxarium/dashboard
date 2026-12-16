<script lang="ts">
	import EmptyState from '#lib/components/common/EmptyState.svelte';
	import PageHeader from '#lib/components/common/PageHeader.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { useShell } from '#lib/features/shell/context.svelte.js';
	import WorkspaceCard from '#lib/features/workspace/WorkspaceCard.svelte';
	import { m } from '#lib/paraglide/messages.js';
	import { to } from '#lib/routes.js';

	/** Your workspaces: where a signed-in person starts on the cloud, and where a new one is made. */
	const shell = useShell();
	let search = $state('');
	const found = $derived(
		shell.workspaces.filter((workspace) =>
			workspace.name.toLowerCase().includes(search.trim().toLowerCase())
		)
	);
</script>

<PageHeader title={m.switcher_workspaces()}>
	{#snippet actions()}
		<Button href={to.newWorkspace()}>{m.workspaces_new()}</Button>
	{/snippet}
</PageHeader>

{#if shell.workspaces.length === 0}
	<EmptyState icon="building" title={m.workspaces_empty()}>
		{#snippet action()}
			<Button href={to.newWorkspace()}>{m.workspaces_new()}</Button>
		{/snippet}
	</EmptyState>
{:else}
	{#if shell.workspaces.length > 6}
		<Input
			type="search"
			class="mb-4 max-w-xs"
			aria-label={m.workspaces_search()}
			placeholder={m.workspaces_search()}
			bind:value={search}
		/>
	{/if}
	<ul class="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
		{#each found as workspace (workspace.id)}
			<WorkspaceCard {workspace} />
		{/each}
	</ul>
	{#if found.length === 0}
		<p class="py-3 text-sm text-gray-11">{m.workspaces_none_found()}</p>
	{/if}
{/if}
