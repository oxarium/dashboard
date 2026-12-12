<script lang="ts">
	import PageHeader from '#lib/components/common/PageHeader.svelte';
	import PillarUnavailable from '#lib/components/common/PillarUnavailable.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import AnalyticsView from '#lib/features/analytics/AnalyticsView.svelte';
	import SettingsDialog from '#lib/features/analytics/SettingsDialog.svelte';
	import { useShell } from '#lib/features/shell/context.svelte.js';
	import { m } from '#lib/paraglide/messages.js';
	import Icon from '@lucide/svelte/icons/chart-no-axes-column';

	const shell = useShell();
	const project = $derived(shell.project!);
	const env = $derived(shell.environment);
	const admin = $derived(shell.can('admin'));
	let settingsOpen = $state(false);
</script>

{#if !shell.has('analytics')}
	<PillarUnavailable name={m.nav_analytics()} icon={Icon} />
{:else}
	<PageHeader title={m.nav_analytics()}>
		{#snippet actions()}
			{#if admin}
				<Button variant="outline" onclick={() => (settingsOpen = true)}>
					{m.nav_settings()}
				</Button>
			{/if}
		{/snippet}
	</PageHeader>
	{#key `${project.id}/${env?.id}`}
		<AnalyticsView projectId={project.id} environmentId={env?.id} canManage={admin} />
	{/key}
	{#if admin}
		<SettingsDialog bind:open={settingsOpen} projectId={project.id} projectName={project.name} />
	{/if}
{/if}
