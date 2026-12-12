<script lang="ts">
	import type { ResolvedPathname } from '$app/types';
	import type { Environment } from '#lib/api/types.js';
	import ActorLabel from '#lib/components/common/ActorLabel.svelte';
	import EnvBadge from '#lib/components/common/EnvBadge.svelte';
	import PageHeader from '#lib/components/common/PageHeader.svelte';
	import RelativeTime from '#lib/components/common/RelativeTime.svelte';
	import Sparkline from '#lib/components/charts/Sparkline.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Skeleton } from '#lib/components/ui/skeleton/index.js';
	import { analyticsQuery } from '#lib/features/analytics/api.js';
	import { approvalActionLabel } from '#lib/features/approvals/actions.js';
	import { approvalsQuery } from '#lib/features/approvals/api.js';
	import { actionLabel, auditDetail } from '#lib/features/audit/actions.js';
	import { auditLogQuery } from '#lib/features/audit/api.js';
	import { billingSummaryQuery } from '#lib/features/billing/api.js';
	import { deploymentsQuery, IN_FLIGHT, servicesQuery } from '#lib/features/compute/api.js';
	import { deploymentFailure } from '#lib/features/compute/status.js';
	import { projectDatabasesQuery } from '#lib/features/databases/api.js';
	import { databaseStatusView, statusMessageText } from '#lib/features/databases/status.js';
	import { authSettingsQuery } from '#lib/features/enduser/api.js';
	import CreateEnvironmentDialog from '#lib/features/environments/CreateEnvironmentDialog.svelte';
	import StatusBadge from '#lib/features/fleet/StatusBadge.svelte';
	import type { StatusView, Tone } from '#lib/features/fleet/status.js';
	import { bytes } from '#lib/features/fleet/units.js';
	import { useShell } from '#lib/features/shell/context.svelte.js';
	import { rememberEnvironment } from '#lib/features/shell/current-env.svelte.js';
	import { compactMoney, compactNumber, change, formatNumber } from '#lib/i18n/format.js';
	import { m } from '#lib/paraglide/messages.js';
	import { to } from '#lib/routes.js';
	import { cn } from '#lib/utils.js';
	import ArrowRightIcon from '@lucide/svelte/icons/arrow-right';
	import ChartIcon from '@lucide/svelte/icons/chart-no-axes-column';
	import CheckIcon from '@lucide/svelte/icons/check';
	import CpuIcon from '@lucide/svelte/icons/cpu';
	import DatabaseIcon from '@lucide/svelte/icons/database';
	import FingerprintIcon from '@lucide/svelte/icons/fingerprint-pattern';
	import PlusIcon from '@lucide/svelte/icons/plus';
	import WalletIcon from '@lucide/svelte/icons/wallet';
	import { createInfiniteQuery, createQuery } from '@tanstack/svelte-query';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	const shell = useShell();
	const ws = $derived(shell.workspace!);
	const project = $derived(shell.project!);
	const env = $derived(shell.environment);
	const admin = $derived(shell.can('admin'));
	const developer = $derived(shell.can('developer'));

	// Everything below is optional: each pillar asks only if the server has it.
	const databases = createQuery(() => ({
		...projectDatabasesQuery(data.projectId),
		enabled: shell.has('databases')
	}));
	const services = createQuery(() => ({
		...servicesQuery(env?.id ?? ''),
		enabled: shell.has('compute') && Boolean(env)
	}));
	const deployments = createInfiniteQuery(() => ({
		...deploymentsQuery(env?.id ?? ''),
		enabled: shell.has('compute') && Boolean(env)
	}));
	/** The newest deployment of the selected environment: in flight, failed, or what runs. */
	const lastDeployment = $derived(deployments.data?.pages[0]?.data[0]);
	const auth = createQuery(() => ({
		...authSettingsQuery(data.projectId),
		enabled: shell.has('auth')
	}));
	const billing = createQuery(() => ({
		...billingSummaryQuery(data.projectId),
		enabled: shell.has('billing')
	}));
	const analytics = createQuery(() => ({
		...analyticsQuery(data.projectId, '7d'),
		enabled: shell.has('analytics')
	}));
	const approvals = createInfiniteQuery(() => ({
		...approvalsQuery(ws.id, 'pending'),
		enabled: shell.has('approvals') && admin
	}));
	const activity = createInfiniteQuery(() => ({
		...auditLogQuery({ kind: 'workspace', workspaceId: ws.id }, { projectId: data.projectId }),
		enabled: shell.has('audit') && admin
	}));

	const databaseByEnv = $derived(
		new Map((databases.data ?? []).map((db) => [db.environment_id, db] as const))
	);
	const database = $derived(env ? databaseByEnv.get(env.id) : undefined);
	const waiting = $derived(
		(approvals.data?.pages.flatMap((p) => p.data) ?? []).filter(
			(a) => a.resource.project_id === data.projectId
		)
	);
	const events = $derived((activity.data?.pages[0]?.data ?? []).slice(0, 6));

	type Tile = {
		id: string;
		name: string;
		icon: typeof CpuIcon;
		href: ResolvedPathname;
		available: boolean;
		loading: boolean;
		/** The headline number with its unit. Undefined = nothing there yet. */
		figure?: string | undefined;
		unit?: string | undefined;
		/** Said instead of a figure when there is none. */
		empty: string;
		/** One line under the figure: a state, or a period with its change. */
		status?: StatusView | undefined;
		note?: string | undefined;
		delta?: string | null | undefined;
		trend?: number[] | undefined;
	};

	const count = (list: { status: string }[], status: string) =>
		list.filter((item) => item.status === status).length;

	const tiles = $derived.by<Tile[]>(() => {
		const slug = ws.slug;
		const envName = env?.name ?? '';
		const home = to.project(slug, project.id);

		const list = services.data ?? [];
		const failed = count(list, 'failed') + count(list, 'degraded');
		const up = count(list, 'running') + count(list, 'scheduled');
		const computeStatus: StatusView | undefined =
			list.length === 0
				? undefined
				: failed > 0
					? { tone: 'danger', label: m.overview_compute_failed({ count: failed }) }
					: lastDeployment && IN_FLIGHT.has(lastDeployment.status)
						? { tone: 'progress', label: m.overview_compute_deploying() }
						: lastDeployment?.status === 'failed'
							? { tone: 'danger', label: m.overview_compute_deploy_failed() }
							: up > 0
								? { tone: 'success', label: m.overview_compute_running({ count: up }) }
								: {
										tone: 'idle',
										label: m.overview_compute_sleeping({ count: count(list, 'sleeping') })
									};

		const revenue = billing.data?.revenue;
		const totals = analytics.data?.totals;
		return [
			{
				id: 'compute',
				name: m.nav_compute(),
				icon: CpuIcon,
				href: env ? to.compute(slug, project.id, envName) : home,
				available: shell.has('compute'),
				loading: services.isPending,
				figure: list.length > 0 ? formatNumber(list.length) : undefined,
				unit: m.overview_compute_services(),
				empty: m.overview_compute_empty(),
				status: computeStatus
			},
			{
				id: 'database',
				name: m.nav_database(),
				icon: DatabaseIcon,
				href: env ? to.database(slug, project.id, envName) : home,
				available: shell.has('databases'),
				loading: databases.isPending,
				figure: database ? bytes(database.size_bytes ?? 0) : undefined,
				unit: database ? m.overview_db_quota({ quota: bytes(database.quota_bytes) }) : undefined,
				empty: m.overview_no_database(),
				status: database ? databaseStatusView(database.status) : undefined
			},
			{
				id: 'auth',
				name: m.nav_auth(),
				icon: FingerprintIcon,
				href: to.projectAuth(slug, project.id),
				available: shell.has('auth'),
				loading: auth.isPending,
				figure: auth.data?.users.total ? formatNumber(auth.data.users.total) : undefined,
				unit: m.overview_auth_users(),
				empty: m.overview_auth_empty(),
				note: auth.data ? m.overview_auth_new({ count: auth.data.users.new_7d }) : undefined
			},
			{
				id: 'billing',
				name: m.nav_billing(),
				icon: WalletIcon,
				href: to.projectBilling(slug, project.id),
				available: shell.has('billing'),
				loading: billing.isPending,
				figure:
					revenue && revenue.last_30d > 0
						? compactMoney(revenue.last_30d, billing.data!.currency)
						: undefined,
				empty:
					billing.data && !billing.data.connection
						? m.overview_billing_no_connection()
						: m.overview_billing_empty(),
				note: m.overview_billing_period(),
				delta: revenue ? change(revenue.last_30d, revenue.previous_30d) : undefined,
				trend: revenue && revenue.last_30d > 0 ? billing.data!.daily : undefined
			},
			{
				id: 'analytics',
				name: m.nav_analytics(),
				icon: ChartIcon,
				href: to.projectAnalytics(slug, project.id),
				available: shell.has('analytics'),
				loading: analytics.isPending,
				figure: analytics.data?.receiving && totals ? compactNumber(totals.visitors) : undefined,
				unit: m.overview_analytics_visitors(),
				empty: m.overview_analytics_empty(),
				note: m.overview_analytics_period(),
				delta:
					analytics.data?.receiving && totals
						? change(totals.visitors, analytics.data.previous.visitors)
						: undefined,
				trend: analytics.data?.receiving
					? analytics.data.series.map((point) => point.visitors)
					: undefined
			}
		];
	});

	/** The one thing most worth doing now. Problems first, then the next step of setting up. */
	type Step = {
		tone: Tone;
		title: string;
		detail?: string | null;
		href: ResolvedPathname;
		action: string;
	};
	const next = $derived.by<Step | null>(() => {
		const slug = ws.slug;
		if (!env) return null;
		if (database?.status === 'failed')
			return {
				tone: 'danger',
				title: m.overview_next_database_failed({ env: env.name }),
				detail: statusMessageText(database.status_message),
				href: to.database(slug, project.id, env.name),
				action: m.overview_next_open()
			};
		if (lastDeployment?.status === 'failed')
			return {
				tone: 'danger',
				title: m.overview_next_deploy_failed({ env: env.name }),
				detail: deploymentFailure(lastDeployment.status_message),
				href: to.compute(slug, project.id, env.name, 'deployments'),
				action: m.overview_next_open()
			};
		if (admin && (billing.data?.awaiting_review ?? 0) > 0)
			return {
				tone: 'warning',
				title: m.overview_next_review({ count: billing.data!.awaiting_review }),
				href: to.projectBilling(slug, project.id),
				action: m.overview_review()
			};
		if (!developer) return null;
		if (shell.has('compute') && services.data?.length === 0)
			return {
				tone: 'neutral',
				title: m.overview_next_deploy({ env: env.name }),
				href: to.compute(slug, project.id, env.name),
				action: m.overview_next_open()
			};
		if (shell.has('databases') && databases.isSuccess && !database)
			return {
				tone: 'neutral',
				title: m.overview_next_database({ env: env.name }),
				href: to.database(slug, project.id, env.name),
				action: m.db_create()
			};
		if (shell.has('variables') && env.variables_count === 0)
			return {
				tone: 'neutral',
				title: m.overview_next_variables({ env: env.name }),
				href: to.variables(slug, project.id, env.name),
				action: m.variables_add()
			};
		return null;
	});

	const STEP_TONE: Record<Tone, string> = {
		danger: 'border-danger/30 bg-danger-subtle text-danger-text',
		warning: 'border-warning-line bg-warning-subtle text-warning-text',
		neutral: 'border-accent-line bg-accent-subtle text-accent-text',
		success: '',
		progress: '',
		idle: ''
	};

	let creating = $state(false);
	const select = (environment: Environment) => rememberEnvironment(project.id, environment.name);
</script>

<PageHeader title={project.name}>
	{#snippet meta()}
		<span class="font-mono text-[12.5px]">{project.slug}</span>
		<span aria-hidden="true">·</span>
		<span>{m.overview_environments_count({ count: shell.environments.length })}</span>
		<span aria-hidden="true">·</span>
		<span>{m.field_created()} <RelativeTime iso={project.created_at} /></span>
	{/snippet}
</PageHeader>

{#if next}
	<div
		class={cn(
			'mb-6 flex animate-rise flex-wrap items-center gap-x-4 gap-y-2 rounded-xl border py-2.5 pr-2.5 pl-4 shadow-xs',
			STEP_TONE[next.tone]
		)}
		role={next.tone === 'danger' ? 'alert' : 'status'}
	>
		<span
			class="size-2 shrink-0 rounded-full bg-current motion-safe:animate-beat"
			aria-hidden="true"
		></span>
		<p class="min-w-0 flex-1 text-sm">
			<span class="font-medium">{next.title}</span>
			{#if next.detail}<span class="opacity-90"> — {next.detail}</span>{/if}
		</p>
		<Button href={next.href} size="sm" variant="outline" class="text-foreground">
			{next.action}
			<ArrowRightIcon aria-hidden="true" />
		</Button>
	</div>
{/if}

<section aria-labelledby="overview-pillars" class="mb-8">
	<h2 id="overview-pillars" class="sr-only">{m.overview_pillars()}</h2>
	<ul class="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
		{#each tiles as tile (tile.id)}
			<li class="min-w-0 max-sm:last:col-span-2">
				<a
					href={tile.href}
					class={cn(
						'flex h-full min-h-[8.25rem] flex-col gap-3 p-4 outline-none focus-visible:ring-2 focus-visible:ring-ring',
						tile.available ? 'card-lift card' : 'hollow'
					)}
				>
					<span class="flex items-center gap-2">
						<span
							class={cn(
								'flex size-7 shrink-0 items-center justify-center rounded-lg',
								tile.available ? 'bg-accent-subtle text-accent-text' : 'bg-gray-3 text-gray-11'
							)}
						>
							<tile.icon class="size-4" aria-hidden="true" />
						</span>
						<span class="truncate text-sm font-medium">{tile.name}</span>
						{#if tile.trend}
							<Sparkline values={tile.trend} width={40} height={20} class="ml-auto shrink-0" />
						{/if}
					</span>
					{#if !tile.available}
						<span class="mt-auto text-[13px] text-gray-11">{m.overview_not_here()}</span>
					{:else if tile.loading}
						<span class="mt-auto grid gap-2" aria-busy="true">
							<Skeleton class="h-6 w-16" />
							<Skeleton class="h-3.5 w-24" />
						</span>
					{:else if !tile.figure}
						<span class="mt-auto grid gap-1 text-[13px] text-gray-11">
							{#if tile.status}<StatusBadge view={tile.status} />{/if}
							<span>{tile.empty}</span>
						</span>
					{:else}
						<span class="mt-auto grid gap-1">
							<span class="flex items-baseline gap-1.5">
								<span class="text-2xl leading-7 font-semibold whitespace-nowrap">
									{tile.figure}
								</span>
								{#if tile.unit}
									<span class="truncate text-[13px] text-gray-11">{tile.unit}</span>
								{/if}
							</span>
							<span
								class="flex h-5 items-center gap-1.5 text-[13px] whitespace-nowrap text-gray-11"
							>
								{#if tile.status}
									<StatusBadge view={tile.status} />
								{:else}
									{#if tile.delta}<span class="font-medium text-foreground">{tile.delta}</span>{/if}
									{#if tile.note}<span class="truncate">{tile.note}</span>{/if}
								{/if}
							</span>
						</span>
					{/if}
				</a>
			</li>
		{/each}
	</ul>
</section>

<div class={cn('grid items-start gap-8', admin && 'lg:grid-cols-[minmax(0,1fr)_19rem]')}>
	<div class="grid min-w-0 gap-8">
		<section aria-labelledby="overview-environments">
			<div class="mb-3 flex min-h-7 items-center gap-3">
				<h2 id="overview-environments" class="text-base font-semibold">{m.nav_environments()}</h2>
				{#if developer && shell.has('environments')}
					<Button variant="ghost" size="sm" class="ml-auto" onclick={() => (creating = true)}>
						<PlusIcon aria-hidden="true" />
						{m.overview_env_new()}
					</Button>
				{/if}
			</div>
			<ul class="divide-y divide-line overflow-hidden card">
				{#each shell.environments as item (item.id)}
					{@const db = databaseByEnv.get(item.id)}
					{@const current = item.id === env?.id}
					<li
						class={cn(
							'relative flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3 transition-colors',
							current && 'bg-gray-2'
						)}
					>
						{#if current}
							<span
								class="absolute inset-y-2 left-0 w-0.5 rounded-full bg-accent-9"
								aria-hidden="true"
							></span>
						{/if}
						<button
							type="button"
							class="flex min-w-0 items-center gap-2 rounded-md text-left outline-none focus-visible:ring-2 focus-visible:ring-ring"
							aria-pressed={current}
							aria-label={m.overview_env_select({ name: item.name })}
							onclick={() => select(item)}
						>
							<span class="truncate font-mono text-[13px] font-medium">{item.name}</span>
							<EnvBadge kind={item.kind} />
							{#if current}
								<span class="inline-flex items-center gap-1 text-xs text-accent-text">
									<CheckIcon class="size-3" aria-hidden="true" />{m.overview_env_current()}
								</span>
							{/if}
						</button>
						<span class="ml-auto flex items-center gap-1 text-[13px]">
							{#if shell.has('databases')}
								<a
									href={to.database(ws.slug, project.id, item.name)}
									class="inline-flex h-7 items-center gap-1.5 rounded-md px-2 text-gray-11 outline-none hover:bg-gray-3 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
								>
									{#if db}
										<StatusBadge view={databaseStatusView(db.status)} />
									{:else}
										<DatabaseIcon class="size-3.5" aria-hidden="true" />{m.overview_no_database()}
									{/if}
								</a>
							{/if}
							{#if shell.has('variables')}
								<a
									href={to.variables(ws.slug, project.id, item.name)}
									class="inline-flex h-7 items-center gap-1.5 rounded-md px-2 text-gray-11 outline-none hover:bg-gray-3 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
								>
									{m.nav_variables()}
									<span class="text-foreground tabular-nums">
										{formatNumber(item.variables_count)}
									</span>
								</a>
							{/if}
						</span>
					</li>
				{/each}
			</ul>
		</section>

		{#if admin && shell.has('audit')}
			<section aria-labelledby="overview-activity">
				<div class="mb-3 flex min-h-7 items-center gap-3">
					<h2 id="overview-activity" class="text-base font-semibold">{m.overview_activity()}</h2>
					{#if events.length > 0}
						<Button variant="ghost" size="sm" class="ml-auto" href={to.audit(ws.slug)}>
							{m.overview_activity_all()}
							<ArrowRightIcon aria-hidden="true" />
						</Button>
					{/if}
				</div>
				{#if activity.isPending}
					<div class="grid gap-4 card p-4" aria-busy="true">
						{#each [0, 1, 2] as i (i)}<Skeleton class="h-4 w-2/3" />{/each}
					</div>
				{:else if events.length === 0}
					<p class="hollow px-4 py-6 text-center text-sm text-gray-11">{m.audit_empty()}</p>
				{:else}
					<ol class="divide-y divide-line card">
						{#each events as event (event.id)}
							{@const detail = auditDetail(event)}
							<li class="flex items-baseline gap-3 px-4 py-2.5 text-sm">
								<span class="min-w-0 flex-1">
									<span class="font-medium">{actionLabel(event.action)}</span>
									{#if event.resource?.name}
										<span class="font-mono text-[12.5px] text-gray-11">{event.resource.name}</span>
									{/if}
									{#if detail}<span class="text-gray-11"> · {detail}</span>{/if}
								</span>
								<span class="hidden max-w-36 truncate text-gray-11 sm:inline-flex">
									<ActorLabel actor={event.actor} />
								</span>
								<RelativeTime iso={event.occurred_at} class="shrink-0 text-xs text-gray-11" />
							</li>
						{/each}
					</ol>
				{/if}
			</section>
		{/if}
	</div>

	{#if admin && shell.has('approvals')}
		<section aria-labelledby="overview-waiting" class="min-w-0">
			<div class="mb-3 flex min-h-7 items-center gap-2">
				<h2 id="overview-waiting" class="text-base font-semibold">{m.overview_waiting()}</h2>
				{#if waiting.length > 0}
					<span
						class="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-warning-subtle px-1.5 text-xs font-semibold text-warning-text tabular-nums ring-1 ring-warning-line"
					>
						{waiting.length}
					</span>
				{/if}
			</div>
			{#if approvals.isPending}
				<div class="grid gap-3 card p-4" aria-busy="true">
					<Skeleton class="h-4 w-3/4" /><Skeleton class="h-3.5 w-1/2" />
				</div>
			{:else if waiting.length === 0}
				<p class="flex items-center justify-center gap-2 hollow px-4 py-6 text-sm text-gray-11">
					<CheckIcon class="size-4 text-success-text" aria-hidden="true" />
					{m.approvals_empty()}
				</p>
			{:else}
				<ul class="divide-y divide-line card">
					{#each waiting.slice(0, 4) as approval (approval.id)}
						<li class="grid gap-1 px-4 py-3 text-sm">
							<p class="flex flex-wrap items-center gap-x-2 gap-y-1">
								<span class="font-medium">{approvalActionLabel(approval.action)}</span>
								{#if approval.resource.key ?? approval.resource.database_ref}
									<code class="rounded bg-gray-3 px-1.5 font-mono text-[12px]">
										{approval.resource.key ?? approval.resource.database_ref}
									</code>
								{/if}
							</p>
							<p class="flex flex-wrap items-center gap-x-1.5 text-[13px] text-gray-11">
								<ActorLabel actor={approval.requested_by} />
								<span aria-hidden="true">·</span>
								<span class="font-mono text-[12px]">{approval.resource.environment_name}</span>
								<span aria-hidden="true">·</span>
								<RelativeTime iso={approval.requested_at} />
							</p>
						</li>
					{/each}
					<li class="p-2">
						<Button variant="outline" size="sm" class="w-full" href={to.approvals(ws.slug)}>
							{m.overview_review()}
							<ArrowRightIcon aria-hidden="true" />
						</Button>
					</li>
				</ul>
			{/if}
		</section>
	{/if}
</div>

<CreateEnvironmentDialog bind:open={creating} projectId={data.projectId} />
