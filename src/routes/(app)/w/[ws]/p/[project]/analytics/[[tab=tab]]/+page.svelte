<script lang="ts" module>
	import { tabIntent } from '#lib/components/common/Lazy.svelte';

	// Analytics v2's sections after the overview load when they are opened, or when the pointer
	// or the focus reaches their name.
	const VIEWS = {
		realtime: () => import('#lib/features/analytics/v2/RealtimeView.svelte'),
		explore: () => import('#lib/features/analytics/v2/ExploreView.svelte'),
		funnels: () => import('#lib/features/analytics/v2/FunnelView.svelte'),
		retention: () => import('#lib/features/analytics/v2/RetentionView.svelte'),
		paths: () => import('#lib/features/analytics/v2/PathsView.svelte'),
		sql: () => import('#lib/features/analytics/v2/SqlView.svelte')
	};
	const onintent = tabIntent(VIEWS);
</script>

<script lang="ts">
	import { page } from '$app/state';
	import EmptyState from '#lib/components/common/EmptyState.svelte';
	import Lazy from '#lib/components/common/Lazy.svelte';
	import PageHeader from '#lib/components/common/PageHeader.svelte';
	import PillarUnavailable from '#lib/components/common/PillarUnavailable.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import AnalyticsView from '#lib/features/analytics/AnalyticsView.svelte';
	import SettingsDialog from '#lib/features/analytics/SettingsDialog.svelte';
	import { analyticsSettingsQuery } from '#lib/features/analytics/api.js';
	import OverviewView from '#lib/features/analytics/v2/OverviewView.svelte';
	import { scope } from '#lib/features/analytics/v2/scope.svelte.js';
	import { useShell } from '#lib/features/shell/context.svelte.js';
	import { fullAnalytics } from '#lib/features/shell/nav.js';
	import { m } from '#lib/paraglide/messages.js';
	import { createQuery } from '@tanstack/svelte-query';

	const shell = useShell();
	const project = $derived(shell.project!);
	const env = $derived(shell.environment);
	// Settings and turning it on: developers (insights.md "Permissions"); erasing: admins.
	const developer = $derived(shell.can('developer'));
	let settingsOpen = $state(false);

	// v2 when the server runs `oxa-analytics` or its own smaller version of it (the overview and
	// realtime); the v1 counters otherwise (and always beneath).
	const v2 = $derived(shell.has('analytics_v2'));
	const full = $derived(fullAnalytics(shell));
	const tab = $derived(v2 ? (page.params.tab ?? '') : '');
	const TITLE: Record<string, () => string> = {
		realtime: m.av2_tab_realtime,
		explore: m.av2_tab_explore,
		funnels: m.av2_tab_funnels,
		retention: m.av2_tab_retention,
		paths: m.av2_tab_paths,
		sql: m.av2_tab_sql
	};
	$effect(() => scope.follow(env?.id));
	// Buckets are wall times of the project's analytics time zone (insights.md "Answers").
	const settings = createQuery(() => ({ ...analyticsSettingsQuery(project.id), enabled: v2 }));
	$effect(() => {
		if (settings.data?.time_zone) scope.timeZone = settings.data.time_zone;
	});
</script>

<svelte:document onpointerover={onintent} onfocusin={onintent} ontouchstart={onintent} />

{#if !shell.has('analytics')}
	<PillarUnavailable name={m.nav_analytics()} />
{:else}
	<PageHeader title={(TITLE[tab] ?? m.nav_analytics)()}>
		{#snippet actions()}
			{#if developer && tab === ''}
				<Button variant="outline" onclick={() => (settingsOpen = true)}>
					{m.nav_settings()}
				</Button>
			{/if}
		{/snippet}
	</PageHeader>
	{#if !v2}
		{#key `${project.id}/${env?.id}`}
			<AnalyticsView projectId={project.id} environmentId={env?.id} canManage={developer} />
		{/key}
	{:else if env}
		{#key `${project.id}/${env.id}`}
			{#if !full && tab !== '' && tab !== 'realtime'}
				<EmptyState title={m.av2_needs_full({ name: TITLE[tab]!() })} />
			{:else if tab === 'sql' && !developer}
				<EmptyState title={m.av2_sql_needs_developer()} />
			{:else if tab === ''}
				<OverviewView environmentId={env.id} />
			{:else}
				<Lazy load={VIEWS[tab as keyof typeof VIEWS]}>
					{#snippet children(View)}<View environmentId={env.id} />{/snippet}
				</Lazy>
			{/if}
		{/key}
	{/if}
	{#if developer}
		<SettingsDialog bind:open={settingsOpen} projectId={project.id} projectName={project.name} />
	{/if}
{/if}
