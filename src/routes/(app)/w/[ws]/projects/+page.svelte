<script lang="ts">
	import Card from '#lib/components/common/Card.svelte';
	import EmptyGuide from '#lib/components/common/EmptyGuide.svelte';
	import PageHeader from '#lib/components/common/PageHeader.svelte';
	import QueryError from '#lib/components/common/QueryError.svelte';
	import RowsSkeleton from '#lib/components/common/RowsSkeleton.svelte';
	import { consumeQueryFlag } from '#lib/components/common/useQueryFlag.svelte.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import CreateProjectDialog from '#lib/features/projects/CreateProjectDialog.svelte';
	import ProjectTable from '#lib/features/projects/ProjectTable.svelte';
	import { projectsQuery } from '#lib/features/projects/api.js';
	import { useShell } from '#lib/features/shell/context.svelte.js';
	import { formatNumber } from '#lib/i18n/format.js';
	import { m } from '#lib/paraglide/messages.js';
	import { to } from '#lib/routes.js';
	import { createInfiniteQuery } from '@tanstack/svelte-query';

	const shell = useShell();
	const ws = $derived(shell.workspace!);
	const projects = createInfiniteQuery(() => projectsQuery(ws.id));
	const list = $derived(projects.data?.pages.flatMap((p) => p.data) ?? []);
	let creating = $state(false);

	consumeQueryFlag('create', () => {
		if (shell.can('developer')) creating = true;
	});
</script>

<PageHeader title={m.nav_projects()}>
	{#snippet actions()}
		{#if shell.can('developer')}
			{#if shell.has('apps')}
				<Button variant="outline" href={to.apps(ws.slug)}>{m.apps_install_one()}</Button>
			{/if}
			<Button onclick={() => (creating = true)}>{m.projects_create()}</Button>
		{/if}
	{/snippet}
</PageHeader>

{#if projects.isPending}
	<RowsSkeleton rows={6} />
{:else if projects.isError}
	<QueryError error={projects.error} retry={() => projects.refetch()} />
{:else if list.length === 0}
	<EmptyGuide
		icon="folders"
		title={m.projects_empty()}
		steps={[
			{ title: m.projects_step1_title(), body: m.projects_step1_body() },
			{ title: m.projects_step2_title(), body: m.projects_step2_body() },
			{ title: m.projects_step3_title(), body: m.projects_step3_body() }
		]}
	/>
{:else}
	<Card title={m.nav_projects()} count={formatNumber(list.length)} flush class="max-w-4xl">
		<ProjectTable projects={list} workspace={ws.slug} />
	</Card>
	{#if projects.hasNextPage}
		<div class="mt-3 flex justify-center">
			<Button
				variant="outline"
				size="sm"
				disabled={projects.isFetchingNextPage}
				onclick={() => projects.fetchNextPage()}
			>
				{projects.isFetchingNextPage ? m.state_loading() : m.action_load_more()}
			</Button>
		</div>
	{/if}
{/if}

<CreateProjectDialog bind:open={creating} workspaceId={ws.id} workspaceSlug={ws.slug} />
