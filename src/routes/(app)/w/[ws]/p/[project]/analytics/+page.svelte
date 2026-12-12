<script lang="ts">
	import PageHeader from '#lib/components/common/PageHeader.svelte';
	import PillarUnavailable from '#lib/components/common/PillarUnavailable.svelte';
	import AnalyticsView from '#lib/features/analytics/AnalyticsView.svelte';
	import { useShell } from '#lib/features/shell/context.svelte.js';
	import { m } from '#lib/paraglide/messages.js';
	import Icon from '@lucide/svelte/icons/chart-no-axes-column';

	const shell = useShell();
	const project = $derived(shell.project!);
</script>

{#if !shell.has('analytics')}
	<PillarUnavailable name={m.nav_analytics()} icon={Icon} />
{:else}
	<PageHeader title={m.nav_analytics()} />
	{#key project.id}
		<AnalyticsView projectId={project.id} />
	{/key}
{/if}
