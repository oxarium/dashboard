<script lang="ts">
	import { toastFailure } from '#lib/components/common/failure-toast.js';
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import type { ResolvedPathname } from '$app/types';
	import type { Approval, AuditEvent } from '#lib/api/types.js';
	import ActorLabel from '#lib/components/common/ActorLabel.svelte';
	import Card from '#lib/components/common/Card.svelte';
	import CopyButton from '#lib/components/common/CopyButton.svelte';
	import EmptyGuide from '#lib/components/common/EmptyGuide.svelte';
	import AppCard from '#lib/features/apps/AppCard.svelte';
	import AppLogo from '#lib/features/apps/AppLogo.svelte';
	import FirstDeploy from '#lib/features/compute/FirstDeploy.svelte';
	import GoneInspector from '#lib/components/common/GoneInspector.svelte';
	import Inspector from '#lib/components/common/Inspector.svelte';
	import QueryError from '#lib/components/common/QueryError.svelte';
	import RelativeTime from '#lib/components/common/RelativeTime.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import RowsSkeleton from '#lib/components/common/RowsSkeleton.svelte';
	import ApprovalDetail from '#lib/features/approvals/ApprovalDetail.svelte';
	import ApproveButton from '#lib/features/approvals/ApproveButton.svelte';
	import RejectDialog from '#lib/features/approvals/RejectDialog.svelte';
	import {
		approvalActionLabel,
		hasMore,
		decisionToast,
		isRetryApproval
	} from '#lib/features/approvals/actions.js';
	import { approvalsQuery, reject } from '#lib/features/approvals/api.js';
	import { refreshAfterDecision } from '#lib/features/approvals/decide.js';
	import {
		actionLabel,
		auditAgent,
		auditDetail,
		auditReason
	} from '#lib/features/audit/actions.js';
	import { auditLogQuery } from '#lib/features/audit/api.js';
	import { billingSummaryQuery } from '#lib/features/billing/api.js';
	import { deploymentsQuery, type Deployment } from '#lib/features/compute/api.js';
	import type { CreatedDeployment } from '#lib/features/compute/definitions-api.js';
	import { repositoryQuery } from '#lib/features/compute/deploys-api.js';
	import { leftBehind } from '#lib/features/compute/disks.js';
	import { deploymentFailure } from '#lib/features/compute/status.js';
	import { statusMessageText } from '#lib/features/databases/status.js';
	import { projectAuthQuery } from '#lib/features/enduser/api.js';
	import FirstBuild from '#lib/features/git/FirstBuild.svelte';
	import LinkedRepository from '#lib/features/git/LinkedRepository.svelte';
	import {
		backupNeed,
		backupsQuery,
		keyUnconfirmed,
		type BackupNeed
	} from '#lib/features/instance/backups.js';
	import { releaseNews, releaseQuery } from '#lib/features/instance/release.js';
	import { storageQuery } from '#lib/features/instance/settings.js';
	import { projectSummaryQuery } from '#lib/features/projects/summary.js';
	import { useShell } from '#lib/features/shell/context.svelte.js';
	import {
		needsOf,
		needTone,
		vitalState,
		type Need,
		type VitalState
	} from '#lib/features/today/model.js';
	import Database from '#lib/features/today/Database.svelte';
	import Domains from '#lib/features/today/Domains.svelte';
	import LiveDeploy from '#lib/features/today/LiveDeploy.svelte';
	import Services from '#lib/features/today/Services.svelte';
	import Timeline from '#lib/features/today/Timeline.svelte';
	import Traffic from '#lib/features/today/Traffic.svelte';
	import { dateTime, formatNumber } from '#lib/i18n/format.js';
	import { patient } from '#lib/patient.js';
	import { m } from '#lib/paraglide/messages.js';
	import { to, withQuery } from '#lib/routes.js';
	import { cn } from '#lib/utils.js';
	import CheckIcon from '@lucide/svelte/icons/check';
	import { createInfiniteQuery, createQuery } from '@tanstack/svelte-query';
	import { toast } from 'svelte-sonner';
	import { SvelteSet } from 'svelte/reactivity';
	import type { PageProps } from './$types';

	/**
	 * Today: the project's name and state on one line with its first actions, then two columns. The
	 * main one holds what runs (the live deployment, traffic, services, database, domains), the
	 * rail what waits on you and what changed. A row acts where it is; choosing one opens it beside
	 * the list, and the address holds which (`?open=`).
	 */
	let { data }: PageProps = $props();
	const shell = useShell();
	const ws = $derived(shell.workspace!);
	const project = $derived(shell.project!);
	const env = $derived(shell.environment);
	const admin = $derived(shell.can('admin'));
	const developer = $derived(shell.can('developer'));
	const here = $derived(to.project(ws.slug, project.id));

	// The same requests as the shell's pulse: asked once, answered from the cache.
	const summary = createQuery(() => ({
		...projectSummaryQuery(data.projectId, env?.id),
		enabled: Boolean(env)
	}));
	const auth = createQuery(() => ({
		...projectAuthQuery(data.projectId),
		enabled: shell.has('auth')
	}));
	const billing = createQuery(() => ({
		...billingSummaryQuery(data.projectId, env?.id),
		enabled: shell.has('billing') && auth.data?.enabled === true
	}));
	const approvals = createInfiniteQuery(() => ({
		...approvalsQuery(ws.id, 'pending', data.projectId),
		enabled: shell.has('approvals') && admin
	}));
	const activity = createInfiniteQuery(() => ({
		...auditLogQuery({ kind: 'workspace', workspaceId: ws.id }, { projectId: data.projectId }),
		enabled: shell.has('audit') && admin
	}));

	// A self-hosted server's operators: the installation's backup asks for them here too.
	const installation = $derived(shell.operator && !shell.cloud && shell.has('instance_backups'));
	const platform = createQuery(() => ({
		...backupsQuery(),
		refetchInterval: false as const,
		enabled: installation
	}));
	// Only a key nobody confirmed makes it matter where the backups are.
	const keyOpen = $derived(
		installation && platform.data !== undefined && keyUnconfirmed(platform.data)
	);
	const storage = createQuery(() => ({ ...storageQuery(), enabled: keyOpen }));
	const backup = $derived(installation ? backupNeed(platform.data, storage.data?.source) : null);
	const BACKUP: Record<BackupNeed, { text: () => string; broken: boolean }> = {
		superseded: { text: m.today_backup_superseded, broken: true },
		late: { text: m.today_backup_late, broken: true },
		key: { text: m.today_backup_key, broken: false }
	};

	// And a newer release of the platform; one that is on its way asks for nothing.
	const release = createQuery(() => ({
		...releaseQuery(),
		refetchInterval: false as const,
		enabled: installation && shell.has('instance_release')
	}));
	const news = $derived.by(() => {
		const found = installation && release.data ? releaseNews(release.data) : null;
		return found?.kind === 'running' ? null : found;
	});

	/** The deployment that puts the first release here, as soon as somebody starts it. */
	let started = $state<CreatedDeployment>();
	const first = $derived.by(() => {
		const compute = summary.data?.compute;
		if (!compute || compute.active_deployment || project.app) return null;
		const latest = compute.latest_deployment;
		const own = started?.environment_id === env?.id ? started : undefined;
		return own && own.number >= (latest?.number ?? 0) ? own : latest;
	});

	const wanting = $derived(
		needsOf({
			summary: summary.data,
			approvals: (approvals.data?.pages.flatMap((p) => p.data) ?? []).filter(
				(a) => a.resource.project_id === data.projectId
			),
			awaitingReview: admin ? (billing.data?.awaiting_review ?? 0) : 0
		})
	);
	// That the first deployment failed, why, and what to do says its own card.
	const needs = $derived(wanting.filter((need) => !(first && need.kind === 'deploy')));
	// A pending request is in "Needs you"; the timeline does not say it twice.
	const events = $derived(
		(activity.data?.pages[0]?.data ?? []).filter((event) => event.action !== 'approval.requested')
	);
	// "Needs you" is drawn once, whole, when every source of it has answered: a row that arrives
	// later would push down what the person is already reading.
	const reviewing = $derived(admin && shell.has('billing') && shell.has('auth'));
	const settled = $derived(
		!env ||
			(!summary.isPending &&
				!(installation && platform.isPending) &&
				!(keyOpen && storage.isPending) &&
				!release.isLoading &&
				!(admin && shell.has('approvals') && approvals.isPending) &&
				!(reviewing && (auth.isPending || (auth.data?.enabled === true && billing.isPending))))
	);

	const STATE: Record<VitalState, { word: () => string; dot: string }> = {
		alive: { word: m.today_status_running, dot: 'text-moss' },
		deploying: { word: m.today_status_deploying, dot: 'text-amber' },
		asleep: { word: m.today_status_asleep, dot: 'text-graphite' },
		broken: { word: m.today_status_degraded, dot: 'text-red' },
		empty: { word: m.today_status_empty, dot: 'text-gray-8' }
	};
	const standing = $derived(summary.data ? vitalState(summary.data) : undefined);
	const compute = $derived(summary.data?.compute ?? null);
	// The address is there from the first deploy on, an app only once a release went live.
	const appUrl = $derived(compute?.active_deployment ? compute.url : null);
	// The live deployment's own card says that the next one begins without a file; then something does need them.
	const serving = $derived(project.app ? undefined : compute?.active_deployment?.id);
	const deploys = createInfiniteQuery(() => ({
		...deploymentsQuery(env?.id ?? ''),
		enabled: serving !== undefined
	}));
	const losing = $derived(
		(deploys.data?.pages[0]?.data ?? []).some(
			(one) => one.id === serving && leftBehind(one).length > 0
		)
	);
	/** The app from the store, or the compose file, that this project is. */
	const app = $derived(shell.has('apps') ? (project.app ?? null) : null);

	/** Where a need that is not a decision is looked at. */
	function place(need: Need): ResolvedPathname {
		const name = env?.name ?? '';
		switch (need.kind) {
			case 'database':
				return to.database(ws.slug, project.id, name);
			case 'services':
				return to.compute(ws.slug, project.id, name);
			case 'deploy':
				return to.compute(ws.slug, project.id, name, 'deployments');
			case 'payments':
				return to.projectBilling(ws.slug, project.id, 'payments');
			case 'approval':
				return withQuery(here, { open: need.id });
		}
	}
	type DeploymentFailure = Deployment['status_message'];
	function title(need: Exclude<Need, { kind: 'approval' }>): {
		text: string;
		detail: string | null;
	} {
		switch (need.kind) {
			case 'database':
				return {
					text: m.today_database_failed(),
					detail: statusMessageText(need.message, shell.cloud)
				};
			case 'services':
				return { text: m.today_services_failed({ count: need.count }), detail: null };
			case 'deploy':
				return {
					text: m.today_deploy_failed({ number: need.number }),
					detail: deploymentFailure(need.message as DeploymentFailure, shell.cloud)
				};
			case 'payments':
				return { text: m.overview_next_review({ count: need.count }), detail: null };
		}
	}

	/** The first step of a project that has nothing yet: an invitation, not a state. */
	const start = $derived.by<{ text: string; href: ResolvedPathname; action: string } | null>(() => {
		// An app from the store arrived with everything it needs.
		if (!env || !developer || !summary.data || app) return null;
		if (summary.data.compute?.services === 0)
			// The first build says for itself how far it is.
			return first
				? null
				: {
						text: m.overview_next_deploy({ env: env.name }),
						href: to.compute(ws.slug, project.id, env.name),
						action: m.overview_next_open()
					};
		// What runs may well do without one: its page is in the navigation.
		if (!summary.data.compute && shell.has('databases') && !summary.data.database)
			return {
				text: m.overview_next_database({ env: env.name }),
				href: to.database(ws.slug, project.id, env.name),
				action: m.db_create()
			};
		return null;
	});
	// Nothing deployed yet: the first deploy fills the wide column instead of a line in the rail.
	const firstDeploy = $derived(Boolean(start) && summary.data?.compute?.services === 0);

	// The other way to begin: a repository, with the deployments tab's own dialog.
	const linkable = $derived((shell.has('github') || shell.has('git')) && shell.has('deploys'));
	const repository = createQuery(() => ({
		...repositoryQuery(project.id),
		enabled: linkable && (firstDeploy || Boolean(first))
	}));
	/** The first release comes out of the project's repository, and the card of its build says how far it is. */
	const firstBuild = $derived(
		linkable && Boolean(first) && (repository.isPending || Boolean(repository.data))
	);
	let linking = $state(false);
	let linkWanted = $state(false);
	const loadLinkDialog = patient(
		() => import('#lib/features/compute/LinkRepositoryDialog.svelte'),
		true
	);

	/** Decided here, still in the list until it is asked again. Sent at once: a click has decided. */
	const decided = new SvelteSet<string>();
	async function send(approval: Approval, decision: () => Promise<Approval>) {
		decided.add(approval.id);
		try {
			const { status } = await decision();
			toast.success(decisionToast(approval, status === 'approved'));
			if (openNeed?.approval.id === approval.id) void close();
		} catch (error) {
			decided.delete(approval.id);
			toastFailure(error);
		}
		refreshAfterDecision(ws.id, approval);
	}

	let rejecting = $state<Approval | null>(null);
	let rejectOpen = $state(false);

	// The open item lives in the address, so it survives a reload and Back closes it.
	const openId = $derived(page.url.searchParams.get('open'));
	const openNeed = $derived(
		needs.find(
			(need): need is Extract<Need, { kind: 'approval' }> =>
				need.kind === 'approval' && need.id === openId
		)
	);
	const openEvent = $derived(
		openId?.startsWith('event-')
			? events.find((event) => `event-${event.id}` === openId)
			: undefined
	);
	const close = () => goto(here, { reset: false });

	/** Arrow keys walk the rows of both lists, like one list. */
	function onkeydown(event: KeyboardEvent & { currentTarget: HTMLElement }) {
		if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
		const rows = [...event.currentTarget.querySelectorAll<HTMLElement>('[data-row]')];
		const at = rows.indexOf(document.activeElement as HTMLElement);
		if (at < 0) return;
		event.preventDefault();
		rows[at + (event.key === 'ArrowDown' ? 1 : -1)]?.focus();
	}

	const CODE = 'font-mono text-[13px]';
	const TERM = 'text-[13px] text-gray-11';
</script>

<svelte:head>
	<title>{project.name}</title>
</svelte:head>

{#snippet approvalObject(approval: Approval)}
	{@const object = approval.resource.key ?? approval.resource.database_ref}
	{#if object}<code class={cn(CODE, 'text-gray-11')}>{object}</code>{/if}
{/snippet}

<!-- Before anything is live the decision is the page's next step, afterwards "Open app" is. -->
{#snippet decide(approval: Approval)}
	{@const busy = decided.has(approval.id)}
	<ApproveButton
		{approval}
		variant={appUrl ? 'outline' : 'default'}
		disabled={busy}
		ondecide={(decision) => void send(approval, decision)}
	/>
	<Button
		size="sm"
		variant="ghost"
		disabled={busy}
		onclick={() => {
			rejecting = approval;
			rejectOpen = true;
		}}
	>
		{m.approvals_reject()}
	</Button>
{/snippet}

<!-- The project's name and state on one line, its first actions at the right. -->
<header
	class="flex flex-wrap items-center gap-x-4 gap-y-3 pt-2 pb-6 sm:pt-6"
	aria-labelledby="today-title"
>
	{#if app?.logo_url}
		<AppLogo name={app.name} src={app.logo_url} class="size-11 rounded-lg p-1.5" />
	{/if}
	<h1 id="today-title" class="font-display text-[34px] leading-10 tracking-[-0.02em]">
		{project.name}
	</h1>
	{#if standing}
		{@const view = STATE[standing]}
		<span
			class="inline-flex h-7 items-center gap-2 rounded-full border border-line bg-sheet px-3 text-[13px] font-medium"
			data-testid="today-status"
		>
			<span class={cn('dot', view.dot)} aria-hidden="true"></span>{view.word()}
			{#if env}<span class="font-normal text-gray-11">{env.name}</span>{/if}
		</span>
	{/if}
	{#if settled && wanting.length === 0 && !backup && !news && !start && !summary.isError && !deploys.isLoading && !losing}
		<span
			class="inline-flex items-center gap-1.5 text-[13px] text-gray-11"
			data-testid="today-calm"
		>
			<CheckIcon class="size-3.5" aria-hidden="true" />{m.today_needs_none()}
		</span>
	{/if}
	{#if env && (shell.has('compute') || appUrl)}
		<div class="flex flex-wrap items-center gap-2 sm:ml-auto">
			{#if shell.has('compute')}
				<Button variant="outline" href={to.compute(ws.slug, project.id, env.name, 'deployments')}>
					{m.compute_tab_deployments()}
				</Button>
			{/if}
			{#if appUrl}
				<Button href={appUrl} target="_blank" rel="noopener noreferrer">
					{m.today_open_app()}
				</Button>
			{/if}
		</div>
	{/if}
</header>

{#snippet installed(id: string, text: string, broken: boolean)}
	<li class="row py-2" data-testid={id}>
		<a
			href={to.serversInstallation()}
			data-row
			class="min-w-0 flex-1 text-[13px] leading-5 outline-none focus-visible:underline focus-visible:underline-offset-4"
		>
			<span class={cn('font-medium', broken && 'text-danger-text')}>{text}</span>
		</a>
		<Button size="sm" variant="outline" href={to.serversInstallation()} tabindex={-1}>
			{m.overview_next_open()}
		</Button>
	</li>
{/snippet}

{#snippet needsCard()}
	{#if summary.isError}
		<Card title={m.today_needs()}>
			<QueryError error={summary.error} retry={() => summary.refetch()} />
		</Card>
	{:else if settled && (needs.length > 0 || backup || news || (start && !firstDeploy))}
		{@const count = needs.length + (backup ? 1 : 0) + (news ? 1 : 0)}
		<Card title={m.today_needs()} count={count > 0 ? formatNumber(count) : undefined} flush>
			<ul class="rows" data-testid="today-needs">
				{#each needs as need (need.id)}
					<li class="row flex-wrap gap-y-1 py-2">
						{#if need.kind === 'approval'}
							{@const approval = need.approval}
							<a
								href={place(need)}
								data-row
								data-sveltekit-reset="false"
								aria-current={openId === need.id ? 'true' : undefined}
								class="min-w-0 flex-1 text-[13px] leading-5 outline-none focus-visible:underline focus-visible:underline-offset-4"
							>
								<span class="font-medium">{approvalActionLabel(approval.action)}</span>
								{@render approvalObject(approval)}
								{#if approval.resource.detail}
									<span class="block truncate">{approval.resource.detail}</span>
								{/if}
								<span class="block truncate text-gray-11">
									<ActorLabel actor={approval.requested_by} /> ·
									<RelativeTime iso={approval.requested_at} />
								</span>
							</a>
							{#if hasMore(approval.action)}
								<Button
									size="sm"
									variant="outline"
									href={place(need)}
									data-sveltekit-reset={false}
									tabindex={-1}
								>
									{m.overview_review()}
								</Button>
							{:else}
								<span class="flex shrink-0 items-center gap-1">{@render decide(approval)}</span>
							{/if}
						{:else}
							{@const line = title(need)}
							<a
								href={place(need)}
								data-row
								class="min-w-0 flex-1 text-[13px] leading-5 outline-none focus-visible:underline focus-visible:underline-offset-4"
							>
								<span class={cn('font-medium', needTone(need) !== 'waiting' && 'text-danger-text')}>
									{line.text}
								</span>
								{#if line.detail}<span class="block text-gray-11">{line.detail}</span>{/if}
							</a>
							<Button size="sm" variant="outline" href={place(need)} tabindex={-1}>
								{need.kind === 'payments' ? m.overview_review() : m.overview_next_open()}
							</Button>
						{/if}
					</li>
				{/each}
				{#if backup}
					{@const line = BACKUP[backup]}
					{@render installed('today-backup', line.text(), line.broken)}
				{/if}
				{#if news?.kind === 'failed'}
					{@render installed('today-release', m.release_failed({ version: news.version }), true)}
				{:else if news}
					{@render installed('today-release', m.today_release({ version: news.version }), false)}
				{/if}
				{#if start && !firstDeploy}
					<li class="row py-2">
						<a href={start.href} data-row class="min-w-0 flex-1 text-[13px] font-medium">
							{start.text}
						</a>
						<Button size="sm" variant="outline" href={start.href} tabindex={-1}>
							{start.action}
						</Button>
					</li>
				{/if}
			</ul>
		</Card>
	{/if}
{/snippet}

{#snippet changedCard()}
	{#if settled && admin && shell.has('audit')}
		<Card title={m.today_changed()} flush>
			{#snippet actions()}
				{#if events.length > 0}
					<a
						href={to.audit(ws.slug)}
						class="rounded-sm text-[13px] text-gray-11 underline-offset-4 outline-none hover:text-foreground hover:underline focus-visible:ring-2 focus-visible:ring-ring"
					>
						{m.today_all_changes()}
					</a>
				{/if}
			{/snippet}
			{#if activity.isLoading}
				<div class="px-5"><RowsSkeleton rows={4} columns={1} /></div>
			{:else if events.length > 0}
				<Timeline
					{events}
					{openId}
					href={(event) => withQuery(here, { open: `event-${event.id}` })}
				/>
			{:else}
				<p class="flex min-h-11 items-center px-5 text-[13px] text-gray-11">
					{m.today_changed_none()}
				</p>
			{/if}
		</Card>
	{/if}
{/snippet}

{#snippet firstDeployCard()}
	{#if env && first && shell.has('compute')}
		<FirstBuild
			projectId={project.id}
			environmentId={env.id}
			branch={env.kind === 'preview' ? env.git_branch : null}
			deployment={first}
			link={repository.data ?? null}
			settings={to.projectSettings(ws.slug, project.id)}
			variables={to.variables(ws.slug, project.id, env.name)}
			onstarted={(deployment) => (started = deployment)}
		/>
	{:else if env && firstDeploy && repository.data}
		<LinkedRepository
			projectId={project.id}
			environmentId={env.id}
			environmentName={env.name}
			branch={env.kind === 'preview' ? env.git_branch : null}
			link={repository.data}
			onstarted={(deployment) => (started = deployment)}
		/>
	{:else if env && firstDeploy && !(linkable && repository.isPending)}
		<EmptyGuide icon="container" title={m.compute_empty({ env: env.name })}>
			{#snippet rows()}
				<FirstDeploy
					projectRef={project.slug}
					environment={env.name}
					tokens={shell.has('tokens') && shell.can('admin')
						? withQuery(to.tokens(ws.slug), { deploy: '1' })
						: null}
				/>
				{#if linkable && repository.isSuccess}
					<div
						class="flex flex-wrap items-center gap-x-3 gap-y-2 border-t border-line py-2.5 pr-3 pl-5 sm:pl-6"
						data-testid="first-deploy-repository"
					>
						<p class="min-w-0 flex-1 text-sm text-gray-11">
							{shell.has('git') ? m.today_git_line() : m.today_github_line()}
						</p>
						{#if shell.can('admin')}
							<Button
								variant="outline"
								size="sm"
								onpointerenter={loadLinkDialog}
								onclick={() => {
									linkWanted = true;
									linking = true;
								}}
							>
								{m.deploys_repository_connect()}
							</Button>
						{/if}
					</div>
				{/if}
			{/snippet}
		</EmptyGuide>
		{#if linkWanted}
			{#await loadLinkDialog() then { default: LinkRepositoryDialog }}
				<LinkRepositoryDialog
					bind:open={linking}
					projectId={project.id}
					workspaceId={ws.id}
					current={null}
				/>
			{/await}
		{/if}
	{/if}
{/snippet}

{#snippet deployCard()}
	{#if env && shell.has('compute') && compute?.active_deployment}
		<LiveDeploy
			projectId={project.id}
			environmentId={env.id}
			activeId={compute.active_deployment.id}
			deployments={to.compute(ws.slug, project.id, env.name, 'deployments')}
			variables={to.variables(ws.slug, project.id, env.name)}
		/>
	{/if}
{/snippet}

{#snippet trafficCard()}
	{#if env && shell.has('analytics')}
		<Traffic
			projectId={data.projectId}
			environmentId={env.id}
			analytics={to.projectAnalytics(ws.slug, project.id)}
		/>
	{/if}
{/snippet}

{#snippet appCard()}
	{#if env && app && summary.data}
		<AppCard
			{project}
			environmentId={env.id}
			live={Boolean(compute?.active_deployment)}
			latest={compute?.latest_deployment ?? null}
			deployments={to.compute(ws.slug, project.id, env.name, 'deployments')}
		/>
	{/if}
{/snippet}

{#snippet servicesCard()}
	<!-- While an app is installed its own card lists them as they come up. -->
	{#if env && shell.has('compute') && (compute?.services ?? 0) > 0 && !(app && !compute?.active_deployment)}
		<Services
			environmentId={env.id}
			environmentName={env.name}
			release={summary.data && (compute?.active_deployment?.id ?? null)}
			first={firstBuild}
			compute={to.compute(ws.slug, project.id, env.name)}
		/>
	{/if}
{/snippet}

{#snippet databaseCard()}
	{#if env && summary.data?.database}
		<Database
			databaseId={summary.data.database.id}
			database={to.database(ws.slug, project.id, env.name)}
		/>
	{/if}
{/snippet}

{#snippet domainsCard()}
	<!-- Only where this server serves domains: elsewhere the list is not there to ask (501). And
	     only once an app answers there: until then "Active" would speak of an address with nothing behind it. -->
	{#if env && shell.has('compute') && shell.has('domains') && compute?.active_deployment}
		<Domains
			environmentId={env.id}
			domains={to.compute(ws.slug, project.id, env.name, 'domains')}
		/>
	{/if}
{/snippet}

<!-- svelte-ignore a11y_no_static_element_interactions (arrow keys between the rows; each row is a link) -->
<div class="grid items-start gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(19rem,1fr)]" {onkeydown}>
	<!-- What runs leads; what waits and what changed stand in the rail. On a phone the
	     columns dissolve so what waits on you comes first, after a first build that is under way. -->
	<div class="@container grid min-w-0 gap-6 max-lg:contents">
		{@render firstDeployCard()}
		{@render appCard()}
		{@render deployCard()}
		{@render trafficCard()}
		{@render servicesCard()}
		<!-- Two compact cards share a row; one alone takes the width (Domains can render nothing). -->
		<div class="grid items-start gap-6 empty:hidden @xl:has-[>:nth-child(2)]:grid-cols-2">
			{@render databaseCard()}
			{@render domainsCard()}
		</div>
	</div>
	<div class="grid min-w-0 gap-6 max-lg:contents">
		<div class={['grid empty:hidden', !(first && needs.length === 0) && 'max-lg:order-first']}>
			{@render needsCard()}
		</div>
		{@render changedCard()}
	</div>
</div>

{#snippet fact(term: string)}
	<dt class={TERM}>{term}</dt>
{/snippet}

<!-- What the caller says about itself: the server stores it as sent and does not check it. -->
{#snippet said(term: string)}
	<dt class={TERM}>{term}<span class="block text-xs">{m.audit_self_reported()}</span></dt>
{/snippet}

{#if openNeed}
	{@const approval = openNeed.approval}
	{@const r = approval.resource}
	<Inspector title={approvalActionLabel(approval.action)} onclose={close}>
		<dl class="grid grid-cols-[6.5rem_minmax(0,1fr)] gap-x-4 gap-y-3 text-sm">
			{#if r.key ?? r.database_ref}
				{@render fact(m.inspector_what())}
				<dd class="flex min-w-0 items-center gap-1">
					<code class={cn(CODE, 'truncate')}>{r.key ?? r.database_ref}</code>
					<CopyButton value={r.key ?? r.database_ref ?? ''} variant="ghost" size="icon-sm" />
				</dd>
			{/if}
			{@render fact(m.inspector_requested_by())}
			<dd><ActorLabel actor={approval.requested_by} /></dd>
			{@render fact(m.inspector_when())}
			<dd>{dateTime(approval.requested_at)}</dd>
			{#if r.environment_name}
				{@render fact(m.inspector_where())}
				<dd><code class={CODE}>{r.environment_name}</code></dd>
			{/if}
			{#if approval.reason}
				{@render fact(m.change_reason())}
				<dd class="break-words">{approval.reason}</dd>
			{/if}
		</dl>
		<div class="mt-4 empty:hidden">
			<ApprovalDetail {approval} class="border border-line bg-sheet p-3 text-[13px] leading-5" />
		</div>
		{#if isRetryApproval(approval.action)}
			<p class="mt-4 text-[13px] text-gray-11">{m.approvals_retry_note()}</p>
		{/if}
		{#snippet footer()}
			{@render decide(approval)}
		{/snippet}
	</Inspector>
{:else if openEvent}
	{@const detail = auditDetail(openEvent, shell.cloud)}
	{@const reason = auditReason(openEvent)}
	<Inspector title={actionLabel(openEvent.action)} onclose={close}>
		{@render eventFacts(openEvent, detail, reason)}
	</Inspector>
{:else if openId && settled}
	<GoneInspector onclose={close} />
{/if}

{#snippet eventFacts(event: AuditEvent, detail: string, reason: string | null)}
	{@const agent = auditAgent(event)}
	<dl class="grid grid-cols-[6.5rem_minmax(0,1fr)] gap-x-4 gap-y-3 text-sm">
		{#if event.resource?.name}
			{@render fact(m.inspector_what())}
			<dd class="flex min-w-0 items-center gap-1">
				<code class={cn(CODE, 'truncate')}>{event.resource.name}</code>
				<CopyButton value={event.resource.name} variant="ghost" size="icon-sm" />
			</dd>
		{/if}
		{@render fact(m.inspector_by())}
		<dd><ActorLabel actor={event.actor} /></dd>
		{@render fact(m.inspector_when())}
		<dd>{dateTime(event.occurred_at)}</dd>
		{#if detail}
			{@render fact(m.inspector_where())}
			<dd class="break-words">{detail}</dd>
		{/if}
		{#if reason}
			{@render fact(m.change_reason())}
			<dd class="break-words">{reason}</dd>
		{/if}
		{#if agent?.name}
			{@render said(m.audit_agent())}
			<dd class="break-words">{agent.name}</dd>
		{/if}
		{#if agent?.prompt}
			{@render said(m.audit_prompt())}
			<dd class="break-words">{agent.prompt}</dd>
		{/if}
		{#if event.ip}
			{@render fact('IP')}
			<dd><code class={CODE}>{event.ip}</code></dd>
		{/if}
		{@render fact('ID')}
		<dd class="flex min-w-0 items-center gap-1">
			<code class={cn(CODE, 'truncate')}>{event.id}</code>
			<CopyButton value={event.id} variant="ghost" size="icon-sm" />
		</dd>
	</dl>
{/snippet}

<RejectDialog
	bind:open={rejectOpen}
	keyName={rejecting?.resource.key ?? null}
	onconfirm={(note) => {
		const approval = rejecting;
		if (approval) void send(approval, () => reject(approval.id, note));
	}}
/>
