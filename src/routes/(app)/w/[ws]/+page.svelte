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
	import { now as clockNow } from '#lib/components/common/now.svelte.js';
	import { summaryQuery } from '#lib/features/workspace/api.js';
	import {
		projectFigures,
		revenueAsOf,
		workspaceFigures,
		type Figure
	} from '#lib/features/workspace/numbers.js';
	import { compactMoney, dateTime, formatNumber, relativeTime } from '#lib/i18n/format.js';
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

	/** A number of the summary as the vital line writes one: the figure, then its word. */
	const said = (figure: Figure): { value: string; word: string } =>
		figure.of === 'revenue'
			? { value: compactMoney(figure.value, figure.currency), word: m.vital_revenue() }
			: {
					value: formatNumber(figure.value),
					word:
						figure.of === 'users'
							? figure.value === 1
								? m.vital_user()
								: m.vital_users()
							: figure.value === 1
								? m.stat_visitor()
								: m.stat_visitors()
				};
	const leadsTo = (figure: Figure): ResolvedPathname | undefined =>
		figure.of === 'users' && shell.has('auth')
			? to.workspaceAuth(ws.slug)
			: figure.of === 'revenue' && shell.has('billing')
				? to.workspaceBilling(ws.slug)
				: undefined;

	// Quiet facts under the title; each leads to its page when it has one.
	const facts = $derived.by(() => {
		const s = summary.data;
		const items: { id: string; value: string; word: string; href?: ResolvedPathname }[] = [];
		if (!s) return items;
		for (const figure of workspaceFigures(s))
			items.push({
				id: figure.of === 'revenue' ? `revenue-${figure.currency}` : figure.of,
				...said(figure),
				href: leadsTo(figure)
			});
		if (shell.has('members'))
			items.push({
				id: 'members',
				word: (s.members === 1 ? m.stat_member() : m.stat_members()).toLowerCase(),
				value: formatNumber(s.members),
				href: to.members(ws.slug)
			});
		if (shell.has('tokens') && admin)
			items.push({
				id: 'tokens',
				word: (s.active_tokens === 1
					? m.stat_active_token()
					: m.stat_active_tokens()
				).toLowerCase(),
				value: formatNumber(s.active_tokens),
				href: to.tokens(ws.slug)
			});
		return items;
	});
	const lines = $derived(
		Object.fromEntries((summary.data?.by_project ?? []).map((line) => [line.project_id, line]))
	);
	const behind = $derived(summary.data ? revenueAsOf(summary.data, clockNow.current) : null);
	const SHOWN = 8;
</script>

<PageHeader title={ws.name}>
	{#snippet meta()}
		<!-- As the vital line writes a figure: the number, then its word. -->
		{#each facts as fact (fact.id)}
			<svelte:element
				this={fact.href ? 'a' : 'span'}
				href={fact.href}
				data-fact={fact.id}
				class={cn(
					'ml-2 rounded-sm',
					fact.href &&
						'underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring'
				)}
			>
				<span class="font-medium text-foreground">{fact.value}</span>
				{fact.word}
			</svelte:element>
		{/each}
		{#if behind}
			<!-- Revenue that is behind says its age; one that keeps up says nothing. -->
			<span class="ml-2" data-testid="numbers-as-of" data-tooltip={dateTime(behind)}>
				{m.analytics_revenue_as_of({ time: relativeTime(behind, clockNow.current) })}
			</span>
		{/if}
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
						{@const figures = projectFigures(lines[project.id])}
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
								{#if figures.length > 0}
									<span
										class="flex shrink-0 gap-3 text-[13px] text-gray-11 max-sm:hidden"
										data-testid="project-numbers"
									>
										{#each figures as figure (figure.of)}
											{@const fact = said(figure)}
											<span>
												<span class="text-foreground">{fact.value}</span>
												{figure.of === 'users'
													? fact.word
													: figure.of === 'visitors'
														? m.analytics_visitors().toLowerCase()
														: ''}
											</span>
										{/each}
									</span>
								{/if}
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
