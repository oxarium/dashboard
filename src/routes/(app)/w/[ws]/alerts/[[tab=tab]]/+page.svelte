<script lang="ts">
	import { page } from '$app/state';
	import EmptyState from '#lib/components/common/EmptyState.svelte';
	import PageHeader from '#lib/components/common/PageHeader.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import PillarUnavailable from '#lib/components/common/PillarUnavailable.svelte';
	import AlertsView from '#lib/features/alerts/AlertsView.svelte';
	import ChannelsView from '#lib/features/alerts/ChannelsView.svelte';
	import RulesView from '#lib/features/alerts/RulesView.svelte';
	import { projectsQuery } from '#lib/features/projects/api.js';
	import { useShell } from '#lib/features/shell/context.svelte.js';
	import { m } from '#lib/paraglide/messages.js';
	import { createInfiniteQuery } from '@tanstack/svelte-query';

	const shell = useShell();
	const ws = $derived(shell.workspace!);
	const tab = $derived(page.params.tab ?? '');
	const admin = $derived(shell.can('admin'));
	const TITLE: Record<string, () => string> = {
		rules: m.alert_tab_rules,
		channels: m.alert_tab_channels
	};
	// Names for the alerts' projects, and the choice a channel has.
	const projects = createInfiniteQuery(() => ({
		...projectsQuery(ws.id),
		enabled: shell.has('projects')
	}));
	const projectList = $derived(projects.data?.pages.flatMap((page) => page.data) ?? []);
	let adding = $state(false);
</script>

<!-- A server from before alerts existed does not list them (`Meta.features`). -->
{#if !shell.has('alerts')}
	<PillarUnavailable name={m.nav_alerts()} />
{:else}
	<PageHeader title={(TITLE[tab] ?? m.nav_alerts)()}>
		{#snippet actions()}
			{#if tab === 'channels' && admin}
				<Button onclick={() => (adding = true)}>{m.alert_channel_add()}</Button>
			{/if}
		{/snippet}
	</PageHeader>

	{#key ws.id}
		{#if tab === 'rules'}
			<RulesView workspaceId={ws.id} />
		{:else if tab === 'channels'}
			{#if admin}
				<ChannelsView workspaceId={ws.id} projects={projectList} bind:adding />
			{:else}
				<EmptyState title={m.alert_channels_admin_only()} />
			{/if}
		{:else}
			<AlertsView workspaceId={ws.id} workspace={ws.slug} projects={projectList} />
		{/if}
	{/key}
{/if}
