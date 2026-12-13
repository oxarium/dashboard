<script lang="ts">
	import PageHeader from '#lib/components/common/PageHeader.svelte';
	import PlanUsageView from '#lib/features/platform/PlanUsageView.svelte';
	import { useShell } from '#lib/features/shell/context.svelte.js';
	import { m } from '#lib/paraglide/messages.js';

	const shell = useShell();
	const ws = $derived(shell.workspace!);
</script>

<PageHeader title={m.nav_plan()}>
	{#snippet meta()}{m.platform_page_description()}{/snippet}
</PageHeader>

{#key ws.id}
	<PlanUsageView workspaceId={ws.id} />
{/key}
