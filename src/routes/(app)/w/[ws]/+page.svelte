<script lang="ts">
	import EmptyState from '#lib/components/common/EmptyState.svelte';
	import PageHeader from '#lib/components/common/PageHeader.svelte';
	import QueryError from '#lib/components/common/QueryError.svelte';
	import Monogram from '#lib/components/common/Monogram.svelte';
	import RelativeTime from '#lib/components/common/RelativeTime.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Skeleton } from '#lib/components/ui/skeleton/index.js';
	import { approvalsQuery } from '#lib/features/approvals/api.js';
	import WaitingList from '#lib/features/approvals/WaitingList.svelte';
	import CreateProjectDialog from '#lib/features/projects/CreateProjectDialog.svelte';
	import { projectsQuery } from '#lib/features/projects/api.js';
	import { useShell } from '#lib/features/shell/context.svelte.js';
	import { summaryQuery } from '#lib/features/workspace/api.js';
	import { formatNumber } from '#lib/i18n/format.js';
	import { m } from '#lib/paraglide/messages.js';
	import { to } from '#lib/routes.js';
	import { cn } from '#lib/utils.js';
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

	const admin = $derived(shell.can('admin'));
	// What waits for an admin, here and as a mark on the project it belongs to.
	const approvals = createInfiniteQuery(() => ({
		...approvalsQuery(ws.id, 'pending'),
		enabled: shell.has('approvals') && admin
	}));
	const waiting = $derived(approvals.data?.pages.flatMap((p) => p.data));
	const waitingIn = $derived.by(() => {
		const counts: Record<string, number> = {};
		for (const approval of waiting ?? []) {
			counts[approval.resource.project_id] = (counts[approval.resource.project_id] ?? 0) + 1;
		}
		return counts;
	});

	// Quiet facts under the title; each leads to its page.
	const facts = $derived.by(() => {
		const s = summary.data;
		const items: { label: string; value: number; href: ResolvedPathname }[] = [];
		if (!s) return items;
		if (shell.has('members'))
			items.push({
				label: s.members === 1 ? m.stat_member() : m.stat_members(),
				value: s.members,
				href: to.members(ws.slug)
			});
		if (shell.has('tokens') && admin)
			items.push({
				label: s.active_tokens === 1 ? m.stat_active_token() : m.stat_active_tokens(),
				value: s.active_tokens,
				href: to.tokens(ws.slug)
			});
		return items;
	});
	const SHOWN = 8;
</script>

<PageHeader title={ws.name}>
	{#snippet meta()}
		<!-- As the vital line writes a figure: the number, then its word. -->
		{#each facts as fact (fact.label)}
			<a
				href={fact.href}
				class="ml-2 rounded-sm underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
			>
				<span class="font-medium text-foreground">{formatNumber(fact.value)}</span>
				{fact.label.toLowerCase()}
			</a>
		{/each}
	{/snippet}
	{#snippet actions()}
		{#if shell.has('projects') && shell.can('developer') && list.length > 0}
			<Button onclick={() => (creating = true)}>{m.projects_create()}</Button>
		{/if}
	{/snippet}
</PageHeader>

{#if summary.isError}
	<div class="mb-6"><QueryError error={summary.error} retry={() => summary.refetch()} /></div>
{/if}

<div
	class={cn(
		'grid items-start gap-8',
		admin && shell.has('approvals') && 'xl:grid-cols-[minmax(0,1fr)_20rem]'
	)}
>
	{#if shell.has('projects')}
		<section aria-labelledby="overview-projects" class="min-w-0">
			<div class="mb-3 flex min-h-7 items-center gap-3">
				<h2 id="overview-projects" class="text-sm font-medium">{m.nav_projects()}</h2>
				{#if list.length > SHOWN}
					<Button variant="ghost" size="sm" class="ml-auto" href={to.projects(ws.slug)}>
						{m.overview_all_projects()}
						<ArrowRightIcon aria-hidden="true" />
					</Button>
				{/if}
			</div>
			{#if projects.isPending}
				<div class="grid gap-3 sm:grid-cols-2" aria-busy="true">
					<Skeleton class="h-10" /><Skeleton class="h-10" />
				</div>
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
				<ul class="grid gap-x-8 gap-y-4 sm:grid-cols-2" aria-labelledby="overview-projects">
					{#each list.slice(0, SHOWN) as project (project.id)}
						{@const count = waitingIn[project.id] ?? 0}
						<li>
							<a
								href={to.project(ws.slug, project.id)}
								class="flex items-center gap-3.5 outline-none focus-visible:ring-2 focus-visible:ring-ring"
							>
								<Monogram name={project.name} seed={project.id} class="size-10 text-base" />
								<span class="grid min-w-0 flex-1 gap-0.5">
									<span class="flex min-w-0 items-center gap-2">
										<span class="min-w-0 flex-1 truncate font-medium">{project.name}</span>
										{#if count > 0}
											<span class="flex shrink-0 items-center gap-1.5 text-[13px]">
												<span class="dot text-amber" aria-hidden="true"></span>
												{m.overview_waiting_count({ count })}
											</span>
										{/if}
									</span>
									<span class="truncate text-[13px] text-gray-11">
										<span class="mr-2 font-mono text-[13px]">{project.slug}</span>
										<RelativeTime iso={project.updated_at} />
									</span>
								</span>
							</a>
						</li>
					{/each}
				</ul>
			{/if}
		</section>
		<CreateProjectDialog bind:open={creating} workspaceId={ws.id} workspaceSlug={ws.slug} />
	{/if}

	{#if admin && shell.has('approvals')}
		<WaitingList
			approvals={approvals.isPending ? undefined : (waiting ?? [])}
			href={to.approvals(ws.slug)}
			headingId="overview-waiting"
			project
		/>
	{/if}
</div>
