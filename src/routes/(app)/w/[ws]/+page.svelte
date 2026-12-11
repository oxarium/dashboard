<script lang="ts">
	import EmptyState from '#lib/components/common/EmptyState.svelte';
	import PageHeader from '#lib/components/common/PageHeader.svelte';
	import QueryError from '#lib/components/common/QueryError.svelte';
	import RowsSkeleton from '#lib/components/common/RowsSkeleton.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Skeleton } from '#lib/components/ui/skeleton/index.js';
	import CreateProjectDialog from '#lib/features/projects/CreateProjectDialog.svelte';
	import ProjectTable from '#lib/features/projects/ProjectTable.svelte';
	import { projectsQuery } from '#lib/features/projects/api.js';
	import { useShell } from '#lib/features/shell/context.svelte.js';
	import { summaryQuery } from '#lib/features/workspace/api.js';
	import { formatNumber } from '#lib/i18n/format.js';
	import { m } from '#lib/paraglide/messages.js';
	import { to } from '#lib/routes.js';
	import type { ResolvedPathname } from '$app/types';
	import ArrowRightIcon from '@lucide/svelte/icons/arrow-right';
	import { createInfiniteQuery, createQuery } from '@tanstack/svelte-query';

	const shell = useShell();
	const ws = $derived(shell.workspace!);
	const summary = createQuery(() => summaryQuery(ws.id));
	const projects = createInfiniteQuery(() => ({
		...projectsQuery(ws.id),
		enabled: shell.has('projects')
	}));
	const list = $derived(projects.data?.pages.flatMap((p) => p.data) ?? []);
	let creating = $state(false);

	type Stat = {
		label: string;
		value: number | undefined;
		href: ResolvedPathname | null;
		attention?: boolean;
	};
	const stats = $derived.by<Stat[]>(() => {
		const s = summary.data;
		const items: Stat[] = [];
		if (shell.has('projects'))
			items.push({ label: m.stat_projects(), value: s?.projects, href: to.projects(ws.slug) });
		if (shell.has('members'))
			items.push({ label: m.stat_members(), value: s?.members, href: to.members(ws.slug) });
		if (shell.has('approvals') && shell.can('admin'))
			items.push({
				label: m.stat_pending_approvals(),
				value: s?.pending_approvals,
				href: to.approvals(ws.slug),
				attention: (s?.pending_approvals ?? 0) > 0
			});
		if (shell.has('tokens') && shell.can('admin'))
			items.push({
				label: m.stat_active_tokens(),
				value: s?.active_tokens,
				href: to.tokens(ws.slug)
			});
		return items;
	});
</script>

<PageHeader title={ws.name} />

{#if summary.isError}
	<QueryError error={summary.error} retry={() => summary.refetch()} />
{:else if stats.length > 0}
	<dl class="mb-8 grid grid-cols-2 overflow-hidden rounded-xl border bg-surface sm:grid-cols-4">
		{#each stats as stat (stat.label)}
			<div
				class="relative border-line px-4 py-3 not-last:border-r max-sm:nth-[2n]:border-r-0 max-sm:nth-[n+3]:border-t"
			>
				<dt class="text-sm text-gray-11">{stat.label}</dt>
				<dd
					class="mt-1 text-xl font-semibold tabular-nums {stat.attention
						? 'text-warning-text'
						: ''}"
				>
					{#if stat.value === undefined}
						<Skeleton class="h-7 w-10" />
					{:else if stat.href}
						<a
							href={stat.href}
							class="outline-none after:absolute after:inset-0 hover:underline focus-visible:after:ring-2 focus-visible:after:ring-ring focus-visible:after:ring-inset"
						>
							{formatNumber(stat.value)}
						</a>
					{:else}
						{formatNumber(stat.value)}
					{/if}
				</dd>
			</div>
		{/each}
	</dl>
{/if}

{#if shell.has('projects')}
	<section aria-labelledby="overview-projects">
		<div class="mb-3 flex items-center gap-3">
			<h2 id="overview-projects" class="text-base font-semibold">{m.nav_projects()}</h2>
			<div class="ml-auto flex items-center gap-2">
				{#if list.length > 0}
					<Button variant="ghost" size="sm" href={to.projects(ws.slug)}>
						{m.overview_all_projects()}
						<ArrowRightIcon aria-hidden="true" />
					</Button>
				{/if}
				{#if shell.can('developer')}
					<Button size="sm" onclick={() => (creating = true)}>{m.projects_create()}</Button>
				{/if}
			</div>
		</div>
		{#if projects.isPending}
			<RowsSkeleton rows={4} />
		{:else if projects.isError}
			<QueryError error={projects.error} retry={() => projects.refetch()} />
		{:else if list.length === 0}
			<EmptyState title={m.projects_empty()}>
				{#snippet action()}
					{#if shell.can('developer')}
						<Button onclick={() => (creating = true)}>{m.projects_create()}</Button>
					{/if}
				{/snippet}
			</EmptyState>
		{:else}
			<ProjectTable projects={list.slice(0, 8)} workspace={ws.slug} />
		{/if}
	</section>
	<CreateProjectDialog bind:open={creating} workspaceId={ws.id} workspaceSlug={ws.slug} />
{/if}
