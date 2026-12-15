<script lang="ts">
	import EmptyState from '#lib/components/common/EmptyState.svelte';
	import PageHeader from '#lib/components/common/PageHeader.svelte';
	import QueryError from '#lib/components/common/QueryError.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import * as Select from '#lib/components/ui/select/index.js';
	import { Skeleton } from '#lib/components/ui/skeleton/index.js';
	import { approvalsQuery } from '#lib/features/approvals/api.js';
	import WaitingList from '#lib/features/approvals/WaitingList.svelte';
	import PlanUsagePanel from '#lib/features/platform/PlanUsagePanel.svelte';
	import { planQuery } from '#lib/features/platform/api.js';
	import CreateProjectDialog from '#lib/features/projects/CreateProjectDialog.svelte';
	import ProjectCard from '#lib/features/projects/ProjectCard.svelte';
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
	/** The same number on a project's card: the header already said "in 30 days". */
	const inCard = (figure: Figure) => ({
		id: figure.of,
		value: said(figure).value,
		word:
			figure.of === 'users'
				? said(figure).word
				: figure.of === 'visitors'
					? m.analytics_visitors().toLowerCase()
					: ''
	});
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
	// Every project of the workspace, found by name or slug and put in the chosen order.
	let search = $state('');
	let sort = $state('recent');
	const SORTS: Record<string, () => string> = { recent: m.sort_recent, name: m.sort_name };
	const shown = $derived.by(() => {
		const term = search.trim().toLowerCase();
		const found = term
			? list.filter(
					(project) =>
						project.name.toLowerCase().includes(term) || project.slug.toLowerCase().includes(term)
				)
			: [...list];
		return found.sort((a, b) =>
			sort === 'name' ? a.name.localeCompare(b.name) : b.updated_at.localeCompare(a.updated_at)
		);
	});
	// Suspended (its renewal was not paid): nothing new starts, so no project is made here.
	const suspended = $derived(summary.data?.status === 'suspended');
	// Nothing new starts in a suspended workspace or one pending deletion (its banner says why).
	const halted = $derived(suspended || summary.data?.status === 'pending_deletion');
	// Beside the projects: the plan and its use, then what waits for an admin.
	const plan = createQuery(() => planQuery(ws.id));
	const planned = $derived(plan.data !== undefined && plan.data.plan.plan !== 'self_host');
	const aside = $derived(planned || (admin && shell.has('approvals')));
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
			<Button disabled={halted} onclick={() => (creating = true)}>
				{m.projects_create()}
			</Button>
		{/if}
	{/snippet}
</PageHeader>

{#if summary.isError}
	<div class="mb-6"><QueryError error={summary.error} retry={() => summary.refetch()} /></div>
{/if}
{#if suspended}
	<div
		class="notice mb-6 flex flex-wrap items-center gap-3 text-sm"
		role="status"
		data-testid="workspace-suspended"
	>
		<span class="min-w-0 flex-1">{m.workspace_suspended_notice()}</span>
		<Button size="sm" variant="outline" href={to.workspacePlan(ws.slug)}>
			{m.nav_billing()}
		</Button>
	</div>
{/if}

<div class={cn('grid items-start gap-8', aside && 'xl:grid-cols-[minmax(0,1fr)_20rem]')}>
	{#if shell.has('projects')}
		<section aria-labelledby="overview-projects" class="min-w-0">
			<div class="mb-3 flex min-h-8 flex-wrap items-center gap-2">
				<h2 id="overview-projects" class="mr-auto text-[15px] font-semibold">
					{m.nav_projects()}
				</h2>
				{#if list.length > 1}
					<Input
						type="search"
						class="h-8 w-48"
						aria-label={m.projects_search()}
						placeholder={m.projects_search()}
						bind:value={search}
					/>
					<Select.Root type="single" value={sort} onValueChange={(value) => (sort = value)}>
						<Select.Trigger size="sm" aria-label={m.sort_label()} class="min-w-40">
							{SORTS[sort]?.()}
						</Select.Trigger>
						<Select.Content>
							{#each Object.entries(SORTS) as [value, label] (value)}
								<Select.Item {value} label={label()}>{label()}</Select.Item>
							{/each}
						</Select.Content>
					</Select.Root>
				{/if}
			</div>
			{#if projects.isPending}
				<div class="grid gap-3 sm:grid-cols-2" aria-busy="true">
					<Skeleton class="h-28" /><Skeleton class="h-28" />
				</div>
			{:else if projects.isError}
				<QueryError error={projects.error} retry={() => projects.refetch()} />
			{:else if list.length === 0}
				<EmptyState title={m.projects_empty()}>
					{#snippet action()}
						{#if shell.can('developer')}
							<Button disabled={halted} onclick={() => (creating = true)}>
								{m.projects_create()}
							</Button>
						{/if}
					{/snippet}
				</EmptyState>
			{:else}
				<ul class="grid gap-3 sm:grid-cols-2 2xl:grid-cols-3" aria-labelledby="overview-projects">
					{#each shown as project (project.id)}
						<ProjectCard
							{project}
							href={to.project(ws.slug, project.id)}
							waiting={waitingIn[project.id] ?? 0}
							firing={lines[project.id]?.firing_alerts ?? 0}
							figures={projectFigures(lines[project.id]).map(inCard)}
						/>
					{/each}
				</ul>
				{#if shown.length === 0}
					<p class="py-3 text-sm text-gray-11">{m.projects_none_found()}</p>
				{/if}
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
		</section>
		<CreateProjectDialog bind:open={creating} workspaceId={ws.id} workspaceSlug={ws.slug} />
	{/if}

	{#if aside}
		<div class="grid min-w-0 gap-8">
			{#if planned}
				<PlanUsagePanel
					workspaceId={ws.id}
					href={to.workspacePlan(ws.slug)}
					owner={shell.can('owner')}
				/>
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
	{/if}
</div>
