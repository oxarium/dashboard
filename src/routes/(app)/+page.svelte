<script lang="ts">
	import CreateWorkspaceDialog from '#lib/components/app/CreateWorkspaceDialog.svelte';
	import EmptyState from '#lib/components/common/EmptyState.svelte';
	import PageHeader from '#lib/components/common/PageHeader.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { m } from '#lib/paraglide/messages.js';

	let creating = $state(false);
</script>

<PageHeader title={m.switcher_workspaces()} />
<EmptyState icon="building" title={m.workspaces_empty()}>
	{#snippet action()}
		<Button onclick={() => (creating = true)}>{m.workspace_create_title()}</Button>
	{/snippet}
</EmptyState>
<CreateWorkspaceDialog bind:open={creating} />
