<script lang="ts">
	import EmptyState from '#lib/components/common/EmptyState.svelte';
	import NoticeBanner from '#lib/components/common/NoticeBanner.svelte';
	import QueryError from '#lib/components/common/QueryError.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import * as Select from '#lib/components/ui/select/index.js';
	import { Skeleton } from '#lib/components/ui/skeleton/index.js';
	import { approvalsQuery } from '#lib/features/approvals/api.js';
	import WaitingList from '#lib/features/approvals/WaitingList.svelte';
	import PlanUsagePanel from '#lib/features/platform/PlanUsagePanel.svelte';
	import { planQuery, usageQuery, wibMonth } from '#lib/features/platform/api.js';
	import CreateProjectDialog from '#lib/features/projects/CreateProjectDialog.svelte';
	import ProjectCard from '#lib/features/projects/ProjectCard.svelte';
	import { projectsQuery } from '#lib/features/projects/api.js';
	import { projectSummaryQuery } from '#lib/features/projects/summary.js';
	import { useShell } from '#lib/features/shell/context.svelte.js';
	import { fullAnalytics } from '#lib/features/shell/nav.js';
	import { now as clockNow } from '#lib/components/common/now.svelte.js';
	import { summaryQuery } from '#lib/features/workspace/api.js';
	import ActivityCard from '#lib/features/workspace/ActivityCard.svelte';
	import FirstSteps, { type Step } from '#lib/features/workspace/FirstSteps.svelte';
	import { daypart, firstName } from '#lib/features/workspace/greeting.js';
	import { getLocale } from '#lib/paraglide/runtime.js';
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
	// The first steps' second: is the first project deployed (its production environment)?
	const first = $derived(list[0] ?? null);
	const firstSummary = createQuery(() => ({
		...projectSummaryQuery(first?.id ?? ''),
		enabled: Boolean(first) && shell.can('admin') && shell.has('compute')
	}));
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
	/** How a figure reads in the line under the greeting, where the window is said once. */
	const inLine = (figure: Figure): { value: string; word: string } =>
		figure.of === 'revenue'
			? { value: compactMoney(figure.value, figure.currency), word: '' }
			: {
					value: formatNumber(figure.value),
					word:
						figure.of === 'users'
							? said(figure).word
							: figure.value === 1
								? m.overview_line_visitor()
								: m.overview_line_visitors()
				};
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

	// The line under the greeting: the workspace's numbers, each leading to its page.
	const facts = $derived.by(() => {
		const s = summary.data;
		const items: {
			id: string;
			windowed: boolean;
			value: string;
			word: string;
			href?: ResolvedPathname;
		}[] = [];
		if (!s) return items;
		for (const figure of workspaceFigures(s))
			items.push({
				id: figure.of === 'revenue' ? `revenue-${figure.currency}` : figure.of,
				windowed: figure.of !== 'users',
				...inLine(figure),
				href: leadsTo(figure)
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
	// Beside the projects: what waits for an admin, then the plan and its use. With neither, the
	// projects have the whole width: most self-hosted servers, most of the time.
	// Plans are the hosted cloud's: a self-hosted install has none.
	const plan = createQuery(() => ({ ...planQuery(ws.id), enabled: shell.cloud }));
	const planned = $derived(plan.data !== undefined && plan.data.plan.plan !== 'self_host');
	const asked = $derived(admin && shell.has('approvals') && (waiting ?? []).length > 0);
	const aside = $derived(planned || asked);

	// Everything under the greeting arrives at once, after its data, so nothing already on
	// screen moves when an answer lands (the cards share these queries through the cache).
	const activityOn = $derived(shell.has('analytics') || shell.has('auth') || shell.has('billing'));
	const week = createQuery(() => ({ ...summaryQuery(ws.id, '7d'), enabled: activityOn }));
	const usage = createQuery(() => ({ ...usageQuery(ws.id, wibMonth()), enabled: planned }));
	// Waits only for what is being fetched: a query that is off, or that failed, never holds it.
	// Usage starts once the plan is known, so a known plan waits for its usage too.
	// Every query's state is read on every run (no `.some` stopping at the first), so each one
	// stays a dependency: a short-circuit left the region waiting on a query it no longer watched.
	const settled = $derived.by(() => {
		const loading = [summary, plan, projects, approvals, week, usage].map(
			(query) => query.isLoading
		);
		const waiting = usage.isPending;
		return !loading.includes(true) && !(planned && waiting);
	});
	// Once shown, the region stays: a query with no answer yet that is asked again counts as
	// loading, and hiding the region would unmount the cards that asked, so they would ask again.
	let shownFor = $state<string | null>(null);
	$effect.pre(() => {
		if (settled) shownFor = ws.id;
	});
	const ready = $derived(settled || shownFor === ws.id);

	// Greeted by name, in the part of the day of the person's own clock.
	const GREETING = {
		morning: m.greeting_morning,
		afternoon: m.greeting_afternoon,
		evening: m.greeting_evening,
		night: m.greeting_night
	} as const;
	const greeting = $derived(
		GREETING[daypart(new Date(clockNow.current).getHours(), getLocale())]({
			name: firstName(shell.account.name)
		})
	);
	// The line reads "87 users. Rp 9m and 17,004 visitors in 30 days.": users are counted over
	// all time, the rest over the window, which is said once.
	const standing = $derived(facts.filter((fact) => !fact.windowed));
	const windowed = $derived(facts.filter((fact) => fact.windowed));
	const joints = $derived.by(() => {
		if (windowed.length < 2) return [] as string[];
		const parts = new Intl.ListFormat(getLocale(), { type: 'conjunction' }).formatToParts(
			windowed.map((_, i) => `\u0000${i}`)
		);
		// The literal after each element (", ", " and "), indexed by the element before it.
		const after: string[] = [];
		let last = -1;
		for (const part of parts)
			if (part.type === 'element') last = Number(part.value.slice(1));
			else if (last >= 0) after[last] = part.value;
		return after;
	});

	// What needs this person now, in one line beside the actions.
	const firing = $derived(summary.data?.firing_alerts ?? 0);
	const pendingApprovals = $derived(admin ? (summary.data?.pending_approvals ?? 0) : 0);
	const NEED =
		'flex items-center gap-2 rounded-sm underline decoration-gray-8 decoration-dotted underline-offset-4 outline-none hover:decoration-current hover:decoration-solid focus-visible:ring-2 focus-visible:ring-ring';

	// A new workspace's first steps, ticked off by what it holds.
	const steps = $derived.by((): Step[] => {
		const s = summary.data;
		if (!s || !admin) return [];
		return [
			{
				id: 'project',
				label: m.step_project(),
				body: m.step_project_body(),
				done: s.projects > 0,
				...(halted ? {} : { onclick: () => (creating = true) })
			},
			// Then what everybody needs next: the app deployed (the project page's three lines). Members
			// have the button above; on a new server nobody can be invited by mail yet.
			...(shell.has('compute')
				? [
						{
							id: 'deploy',
							label: m.step_deploy(),
							body: m.step_deploy_body(),
							done: (firstSummary.data?.compute?.services ?? 0) > 0,
							...(first ? { href: to.project(ws.slug, first.id) } : {})
						}
					]
				: []),
			...(shell.has('tokens')
				? [
						{
							id: 'agent',
							label: m.step_agent(),
							body: m.step_agent_body(),
							done: s.active_tokens > 0,
							href: to.tokens(ws.slug)
						}
					]
				: [])
		];
	});
	// News for a workspace whose projects now have analytics v2: the newest project's sections.
	const analyticsProject = $derived(
		shell.has('analytics') && fullAnalytics(shell) && list[0]
			? [...list].sort((a, b) => b.updated_at.localeCompare(a.updated_at))[0]
			: undefined
	);
</script>

<svelte:head>
	<title>{ws.name}</title>
</svelte:head>

<!-- The greeting, what the workspace holds in one line, the two first actions and whether
     anything needs this person. -->
<header class="pt-4 pb-8 sm:pt-8" aria-labelledby="overview-greeting">
	<h1
		id="overview-greeting"
		class="font-display text-[34px] leading-10 tracking-[-0.02em] sm:text-greeting"
	>
		<span class="sr-only">{ws.name}: </span>{greeting}
	</h1>
	<p
		class="mt-3 min-h-12 text-[15px] leading-6 text-gray-11 sm:min-h-6"
		data-testid="overview-line"
	>
		{#snippet figureLink(fact: (typeof facts)[number])}
			<svelte:element
				this={fact.href ? 'a' : 'span'}
				href={fact.href}
				data-fact={fact.id}
				class={cn(
					'rounded-sm',
					fact.href &&
						'underline decoration-gray-8 decoration-dotted underline-offset-4 outline-none hover:decoration-current hover:decoration-solid focus-visible:ring-2 focus-visible:ring-ring'
				)}
			>
				<span class="font-medium text-foreground">{fact.value}</span>{fact.word
					? ` ${fact.word}`
					: ''}
			</svelte:element>
		{/snippet}
		{#each standing as fact (fact.id)}{@render figureLink(fact)}{windowed.length
				? '. '
				: '.'}{/each}
		{#each windowed as fact, i (fact.id)}{@render figureLink(fact)}{joints[i] ?? ''}{/each}
		{#if windowed.length}{` ${m.overview_line_window()}.`}{/if}
		{#if summary.data && facts.length === 0}
			<span data-testid="overview-line-empty">
				{summary.data.projects > 0 ? m.overview_line_unseen() : m.overview_line_idle()}
			</span>
		{/if}
		{#if behind}
			<!-- Revenue that is behind says its age; one that keeps up says nothing. -->
			<span class="ml-2" data-testid="numbers-as-of" data-tooltip={dateTime(behind)}>
				{m.analytics_revenue_as_of({ time: relativeTime(behind, clockNow.current) })}
			</span>
		{/if}
	</p>
	<div class="mt-6 flex flex-wrap items-center gap-3">
		{#if shell.has('projects') && shell.can('developer')}
			<Button size="lg" disabled={halted} onclick={() => (creating = true)}>
				{m.projects_create()}
			</Button>
		{/if}
		{#if shell.has('members') && admin}
			<Button size="lg" variant="outline" href={to.members(ws.slug)}>
				{m.members_invite()}
			</Button>
		{/if}
		<!-- Every need on its own, each leading to where it is dealt with; calm when none. Before
		     the answer the row holds its place. -->
		{#if !summary.data}
			<p class="invisible text-sm font-medium sm:ml-auto" aria-hidden="true">
				{m.overview_status_calm()}
			</p>
		{:else}
			<ul
				class="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm font-medium sm:ml-auto"
				data-testid="overview-status"
			>
				{#if firing > 0}
					<li>
						<a href={to.alerts(ws.slug)} class={NEED}>
							<span class="dot text-red" aria-hidden="true"></span>
							{m.sidebar_status_firing({ count: firing })}
						</a>
					</li>
				{/if}
				{#if pendingApprovals > 0}
					<li>
						<a href={to.approvals(ws.slug)} class={NEED}>
							<span class="dot text-amber" aria-hidden="true"></span>
							{m.overview_status_waiting({ count: pendingApprovals })}
						</a>
					</li>
				{/if}
				{#if firing === 0 && pendingApprovals === 0}
					<li class="flex items-center gap-2">
						<span class="dot text-moss" aria-hidden="true"></span>
						{m.overview_status_calm()}
					</li>
				{/if}
			</ul>
		{/if}
	</div>
</header>

{#if summary.isError}
	<div class="mb-6"><QueryError error={summary.error} retry={() => summary.refetch()} /></div>
{/if}
{#if suspended}
	<div
		class="mb-6 flex min-h-11 flex-wrap items-center gap-x-4 gap-y-1 rounded-lg border border-line bg-warning-subtle px-5 py-2 text-sm shadow-(--elev-sm)"
		role="status"
		data-testid="workspace-suspended"
	>
		<span class="min-w-0 flex-1">{m.workspace_suspended_notice()}</span>
		<Button size="sm" variant="outline" href={to.workspacePlan(ws.slug)}>
			{m.nav_billing()}
		</Button>
	</div>
{/if}

{#if ready}
	<div class="mb-6 grid gap-6 empty:hidden">
		{#if shell.has('apps') && shell.can('developer') && !halted}
			<NoticeBanner
				id="apps"
				icon="layout-grid"
				title={m.apps_notice_title()}
				action={{ href: to.apps(ws.slug), label: m.apps_notice_go() }}
			/>
		{:else if analyticsProject}
			<NoticeBanner
				id="analytics-v2"
				icon="chart-column"
				title={m.notice_analytics_title()}
				action={{
					href: to.projectAnalytics(ws.slug, analyticsProject.id),
					label: m.notice_analytics_go({ project: analyticsProject.name })
				}}
			/>
		{/if}
		{#if steps.length > 0}
			<FirstSteps workspaceId={ws.id} {steps} />
		{/if}
	</div>

	<div class={cn('grid items-start gap-6', aside && 'xl:grid-cols-[minmax(0,1fr)_21rem]')}>
		<div class="grid min-w-0 gap-8">
			{#if shell.has('analytics') || shell.has('auth') || shell.has('billing')}
				<ActivityCard workspaceId={ws.id} />
			{/if}
			{#if shell.has('projects')}
				<section aria-labelledby="overview-projects" class="min-w-0">
					<div class="mb-3 flex min-h-8 flex-wrap items-center gap-2">
						<h2 id="overview-projects" class="mr-auto text-[15px] font-semibold">
							{m.nav_projects()}
						</h2>
						{#if list.length > 8}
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
						<EmptyState icon="folders" title={m.projects_empty()} />
					{:else}
						<ul
							class={cn('grid gap-3 sm:grid-cols-2 2xl:grid-cols-3', !aside && 'xl:grid-cols-3')}
							aria-labelledby="overview-projects"
						>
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
			{/if}
		</div>

		{#if aside}
			<div class="grid min-w-0 gap-6">
				<!-- What waits for this person comes before the plan; nothing shows when nothing waits. -->
				{#if asked}
					<WaitingList approvals={waiting ?? []} href={to.approvals(ws.slug)} project />
				{/if}
				{#if planned}
					<PlanUsagePanel
						workspaceId={ws.id}
						href={to.workspacePlan(ws.slug)}
						owner={shell.can('owner')}
					/>
				{/if}
			</div>
		{/if}
	</div>
{:else}
	<div class="grid gap-6" aria-busy="true">
		<Skeleton class="h-36 rounded-lg" />
		<div class={cn('grid items-start gap-6', aside && 'xl:grid-cols-[minmax(0,1fr)_21rem]')}>
			<Skeleton class="h-64 rounded-lg" />
			{#if aside}<Skeleton class="h-64 rounded-lg" />{/if}
		</div>
	</div>
{/if}

{#if shell.has('projects')}
	<CreateProjectDialog bind:open={creating} workspaceId={ws.id} workspaceSlug={ws.slug} />
{/if}
