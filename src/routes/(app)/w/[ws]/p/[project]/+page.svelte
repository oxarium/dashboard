<script lang="ts">
	import { toastFailure } from '#lib/components/common/failure-toast.js';
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import type { ResolvedPathname } from '$app/types';
	import type { Approval, AuditEvent } from '#lib/api/types.js';
	import ActorLabel from '#lib/components/common/ActorLabel.svelte';
	import Card from '#lib/components/common/Card.svelte';
	import { now as clockNow } from '#lib/components/common/now.svelte.js';
	import StatRow, { type Stat } from '#lib/components/data/StatRow.svelte';
	import CopyButton from '#lib/components/common/CopyButton.svelte';
	import GoneInspector from '#lib/components/common/GoneInspector.svelte';
	import Inspector from '#lib/components/common/Inspector.svelte';
	import QueryError from '#lib/components/common/QueryError.svelte';
	import RelativeTime from '#lib/components/common/RelativeTime.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import RowsSkeleton from '#lib/components/common/RowsSkeleton.svelte';
	import RejectDialog from '#lib/features/approvals/RejectDialog.svelte';
	import { approvalActionLabel, isRetryApproval } from '#lib/features/approvals/actions.js';
	import { approvalsQuery, approve, reject } from '#lib/features/approvals/api.js';
	import { refreshAfterDecision } from '#lib/features/approvals/decide.js';
	import {
		actionLabel,
		auditAgent,
		auditDetail,
		auditReason
	} from '#lib/features/audit/actions.js';
	import { auditLogQuery } from '#lib/features/audit/api.js';
	import { billingSummaryQuery } from '#lib/features/billing/api.js';
	import type { Deployment } from '#lib/features/compute/api.js';
	import { deploymentFailure } from '#lib/features/compute/status.js';
	import { statusMessageText } from '#lib/features/databases/status.js';
	import { projectAuthQuery } from '#lib/features/enduser/api.js';
	import { projectSummaryQuery } from '#lib/features/projects/summary.js';
	import { useShell } from '#lib/features/shell/context.svelte.js';
	import { bytes } from '#lib/features/fleet/units.js';
	import {
		needsOf,
		needTone,
		vitalState,
		type Need,
		type VitalState
	} from '#lib/features/today/model.js';
	import { compactMoney, dateTime, formatNumber, relativeTime } from '#lib/i18n/format.js';
	import { m } from '#lib/paraglide/messages.js';
	import { to, withQuery } from '#lib/routes.js';
	import { cn } from '#lib/utils.js';
	import CheckIcon from '@lucide/svelte/icons/check';
	import { createInfiniteQuery, createQuery } from '@tanstack/svelte-query';
	import { onDestroy } from 'svelte';
	import { SvelteMap } from 'svelte/reactivity';
	import type { PageProps } from './$types';

	/**
	 * Today: the project's name and one plain sentence of how it is, its first actions, its
	 * figures in one card, then what needs you and what changed, each a card. A row acts where it
	 * is; choosing one opens it beside the list, and the address holds which (`?open=`).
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

	const needs = $derived(
		needsOf({
			summary: summary.data,
			approvals: (approvals.data?.pages.flatMap((p) => p.data) ?? []).filter(
				(a) => a.resource.project_id === data.projectId
			),
			awaitingReview: admin ? (billing.data?.awaiting_review ?? 0) : 0
		})
	);
	const events = $derived((activity.data?.pages[0]?.data ?? []).slice(0, 12));
	const signups = $derived(auth.data?.users.new_7d ?? 0);
	// "Needs you" is drawn once, whole, when every source of it has answered: a row that arrives
	// later would push down what the person is already reading.
	const reviewing = $derived(admin && shell.has('billing') && shell.has('auth'));
	const settled = $derived(
		!env ||
			(!summary.isPending &&
				!(admin && shell.has('approvals') && approvals.isPending) &&
				!(reviewing && (auth.isPending || (auth.data?.enabled === true && billing.isPending))))
	);

	const STATE: Record<
		VitalState,
		{ line: (input: { env: string }) => string; word: () => string; dot: string }
	> = {
		alive: { line: m.today_running_in, word: m.today_status_running, dot: 'text-moss' },
		deploying: { line: m.today_deploying_to, word: m.today_status_deploying, dot: 'text-amber' },
		asleep: { line: m.today_asleep_in, word: m.today_status_asleep, dot: 'text-graphite' },
		broken: { line: m.today_broken_in, word: m.today_status_degraded, dot: 'text-red' },
		empty: { line: m.today_empty_in, word: m.today_status_empty, dot: 'text-gray-8' }
	};
	const standing = $derived(summary.data ? vitalState(summary.data) : undefined);
	const compute = $derived(summary.data?.compute ?? null);
	const appUrl = $derived(compute?.url ?? null);

	/** Under the title, in plain words: "Running in production. Last deploy 2 h ago." The counts
	 *  are the card's below, so the sentence does not repeat them. */
	const line = $derived.by(() => {
		if (!env || !standing) return '';
		const first = STATE[standing].line({ env: env.name });
		const deploy = compute?.active_deployment;
		if (!deploy) return first;
		const rest = m.today_last_deploy({ time: relativeTime(deploy.created_at, clockNow.current) });
		return `${first} ${rest.charAt(0).toUpperCase()}${rest.slice(1)}.`;
	});

	// The figures come whole, once every source of them has answered, so no cell pops in late.
	const figuresSettled = $derived(
		Boolean(summary.data) &&
			!(shell.has('auth') && auth.isPending) &&
			!(shell.has('billing') && auth.data?.enabled === true && billing.isPending)
	);
	const stats = $derived.by<Stat[]>(() => {
		const data = summary.data;
		if (!data || !standing) return [];
		const view = STATE[standing];
		const list: Stat[] = [];
		const database = data.database;
		const statusSub =
			compute && compute.failed > 0
				? m.today_services_failed({ count: compute.failed })
				: database?.status === 'failed'
					? m.today_database_failed()
					: undefined;
		list.push({
			label: m.today_stat_status(),
			value: view.word(),
			dot: view.dot,
			sub: statusSub,
			testid: 'today-status'
		});
		if (compute && compute.services > 0) {
			// Only the exceptions: "4" says it when every service runs.
			const all = compute.running === compute.services;
			const sub = [
				!all && compute.running > 0
					? m.today_sub_running({ count: formatNumber(compute.running) })
					: '',
				compute.sleeping > 0 ? m.today_sub_asleep({ count: formatNumber(compute.sleeping) }) : '',
				compute.failed > 0 ? m.today_sub_failed({ count: formatNumber(compute.failed) }) : ''
			]
				.filter(Boolean)
				.join(' · ');
			list.push({
				label: m.today_stat_services(),
				value: formatNumber(compute.services),
				sub: sub || undefined,
				testid: 'today-services'
			});
		}
		if (database && database.status !== 'failed')
			list.push({
				label: m.today_stat_database(),
				value: bytes(database.size_bytes ?? 0),
				sub: m.today_sub_of({ quota: bytes(database.quota_bytes) }),
				testid: 'today-database'
			});
		const users = auth.data?.users.total ?? 0;
		if (users > 0)
			list.push({
				label: m.today_stat_users(),
				value: formatNumber(users),
				sub: signups > 0 ? m.today_sub_new_week({ count: formatNumber(signups) }) : undefined,
				testid: 'today-users'
			});
		const revenue = billing.data?.revenue.last_30d ?? 0;
		if (revenue > 0 && billing.data)
			list.push({
				label: m.today_stat_revenue(),
				value: compactMoney(revenue, billing.data.currency),
				sub: m.today_sub_30d(),
				testid: 'today-revenue'
			});
		return list.slice(0, 4);
	});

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
		if (!env || !developer || !summary.data) return null;
		if (summary.data.compute?.services === 0)
			return {
				text: m.overview_next_deploy({ env: env.name }),
				href: to.compute(ws.slug, project.id, env.name),
				action: m.overview_next_open()
			};
		if (shell.has('databases') && !summary.data.database)
			return {
				text: m.overview_next_database({ env: env.name }),
				href: to.database(ws.slug, project.id, env.name),
				action: m.db_create()
			};
		return null;
	});

	// Approving answers at once and can be taken back for a few seconds: the request leaves when
	// the time is up (or when the page is left), so "Undo" never has to undo anything on the server.
	const UNDO_MS = 5000;
	const leaving = new SvelteMap<
		string,
		{ approval: Approval; timer: ReturnType<typeof setTimeout> }
	>();
	async function send(approval: Approval, decision: () => Promise<Approval>) {
		try {
			await decision();
		} catch (error) {
			toastFailure(error);
		} finally {
			refreshAfterDecision(ws.id, approval);
		}
	}
	function commit(id: string) {
		const entry = leaving.get(id);
		if (!entry) return;
		clearTimeout(entry.timer);
		void send(entry.approval, () => approve(id)).finally(() => leaving.delete(id));
	}
	function approveSoon(approval: Approval) {
		if (leaving.has(approval.id)) return;
		leaving.set(approval.id, { approval, timer: setTimeout(() => commit(approval.id), UNDO_MS) });
	}
	function undo(id: string) {
		const entry = leaving.get(id);
		if (!entry) return;
		clearTimeout(entry.timer);
		leaving.delete(id);
	}
	onDestroy(() => {
		for (const id of [...leaving.keys()]) commit(id);
	});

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

	const MAIN =
		'flex min-w-0 flex-1 flex-wrap items-baseline gap-x-2 self-stretch py-2.5 outline-none focus-visible:underline focus-visible:underline-offset-4';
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

{#snippet decide(approval: Approval)}
	<Button size="sm" variant="outline" onclick={() => approveSoon(approval)}>
		{m.approvals_approve()}
	</Button>
	<Button
		size="sm"
		variant="ghost"
		onclick={() => {
			rejecting = approval;
			rejectOpen = true;
		}}
	>
		{m.approvals_reject()}
	</Button>
{/snippet}

{#snippet approved(id: string)}
	<span class="flex items-center gap-1.5 text-[13px] font-medium" role="status">
		<CheckIcon class="size-3.5" aria-hidden="true" />
		{m.today_approved()}
	</span>
	<Button size="sm" variant="ghost" onclick={() => undo(id)}>{m.action_undo()}</Button>
{/snippet}

<!-- The project's name, how it is in one sentence, and its first actions. -->
<section class="pt-4 pb-8 sm:pt-8" aria-labelledby="today-title">
	<h1
		id="today-title"
		class="font-display text-[34px] leading-10 tracking-[-0.02em] sm:text-greeting"
	>
		{project.name}
	</h1>
	<p class="mt-3 min-h-12 text-[15px] leading-6 text-gray-11 sm:min-h-6" data-testid="today-line">
		{line}
	</p>
	{#if env && (shell.has('compute') || appUrl)}
		<div class="mt-6 flex flex-wrap items-center gap-3">
			{#if appUrl}
				<Button size="lg" href={appUrl} target="_blank" rel="noopener noreferrer">
					{m.today_open_app()}
				</Button>
			{/if}
			{#if shell.has('compute')}
				<Button
					size="lg"
					variant={appUrl ? 'outline' : 'default'}
					href={to.compute(ws.slug, project.id, env.name, 'deployments')}
				>
					{m.compute_tab_deployments()}
				</Button>
			{/if}
		</div>
	{/if}
</section>

<!-- svelte-ignore a11y_no_static_element_interactions (arrow keys between the rows; each row is a link) -->
<div class="grid gap-6" {onkeydown}>
	{#if env && !summary.isError}
		<Card title={m.today_overview()} flush>
			{#if figuresSettled}
				<StatRow {stats} testid="today-figures" />
			{:else}
				<div aria-busy="true"><StatRow stats={[]} loading={4} /></div>
			{/if}
		</Card>
	{/if}

	<Card
		title={m.today_needs()}
		count={settled && needs.length > 0 ? formatNumber(needs.length) : undefined}
		flush
	>
		{#if summary.isError}
			<div class="p-5">
				<QueryError error={summary.error} retry={() => summary.refetch()} />
			</div>
		{:else if !settled}
			<!-- Holds the room of the calm answer (one row), so the card below does not jump. -->
			<div class="px-5"><RowsSkeleton rows={1} columns={1} /></div>
		{:else}
			<ul class="rows">
				{#each needs as need (need.id)}
					<li class="row">
						{#if need.kind === 'approval'}
							{@const approval = need.approval}
							<a
								href={place(need)}
								data-row
								data-sveltekit-reset="false"
								aria-current={openId === need.id ? 'true' : undefined}
								class={MAIN}
							>
								<span class="font-medium">{approvalActionLabel(approval.action)}</span>
								{@render approvalObject(approval)}
							</a>
							<span class="hidden w-40 truncate text-[13px] text-gray-11 sm:block">
								<ActorLabel actor={approval.requested_by} />
							</span>
							<RelativeTime
								iso={approval.requested_at}
								class="hidden w-24 shrink-0 text-right text-[13px] text-gray-11 md:block"
							/>
							<span class="flex shrink-0 items-center gap-1">
								{#if leaving.has(approval.id)}
									{@render approved(approval.id)}
								{:else}
									{@render decide(approval)}
								{/if}
							</span>
						{:else}
							{@const line = title(need)}
							<a href={place(need)} data-row class={MAIN}>
								<span class={cn('font-medium', needTone(need) !== 'waiting' && 'text-danger-text')}>
									{line.text}
								</span>
								{#if line.detail}<span class="text-gray-11">{line.detail}</span>{/if}
							</a>
							<Button size="sm" variant="outline" href={place(need)} tabindex={-1}>
								{need.kind === 'payments' ? m.overview_review() : m.overview_next_open()}
							</Button>
						{/if}
					</li>
				{/each}
				{#if start}
					<li class="row">
						<a href={start.href} data-row class={MAIN}>{start.text}</a>
						<Button size="sm" variant="outline" href={start.href} tabindex={-1}>
							{start.action}
						</Button>
					</li>
				{/if}
				{#if needs.length === 0 && !start}
					<li class="flex min-h-11 items-center px-5 text-gray-11">
						{m.today_needs_none()}
					</li>
				{/if}
			</ul>
		{/if}
	</Card>

	<!-- After "Needs you" has its rows, so this card never moves. -->
	{#if settled}
		<!-- The list stops at 12: a count only while it is whole, else "All changes" says the rest. -->
		<Card
			title={m.today_changed()}
			count={events.length > 0 && events.length < 12 ? formatNumber(events.length) : undefined}
			flush
		>
			{#snippet actions()}
				{#if admin && shell.has('audit') && events.length > 0}
					<a
						href={to.audit(ws.slug)}
						class="rounded-sm text-[13px] text-gray-11 underline-offset-4 outline-none hover:text-foreground hover:underline focus-visible:ring-2 focus-visible:ring-ring"
					>
						{m.today_all_changes()}
					</a>
				{/if}
			{/snippet}
			{#if activity.isLoading}
				<div class="px-5"><RowsSkeleton rows={4} /></div>
			{:else}
				<ul class="rows">
					{#each events as event (event.id)}
						{@const detail = auditDetail(event)}
						<li class="row">
							<a
								href={withQuery(here, { open: `event-${event.id}` })}
								data-row
								data-sveltekit-reset="false"
								aria-current={openId === `event-${event.id}` ? 'true' : undefined}
								class={MAIN}
							>
								<span class="font-medium">{actionLabel(event.action)}</span>
								{#if event.resource?.name}<code class={cn(CODE, 'text-gray-11')}>
										{event.resource.name}
									</code>{/if}
								{#if detail}<span class="text-gray-11">{detail}</span>{/if}
							</a>
							<span class="hidden w-40 truncate text-[13px] text-gray-11 sm:block">
								<ActorLabel actor={event.actor} />
							</span>
							<RelativeTime
								iso={event.occurred_at}
								class="w-24 shrink-0 text-right text-[13px] text-gray-11"
							/>
						</li>
					{/each}
					{#if events.length === 0}
						{@const last = summary.data?.last_activity}
						<li class="flex min-h-11 items-center gap-x-4 px-5 text-gray-11">
							{#if last}
								<span class="min-w-0 flex-1 font-medium text-foreground">
									{actionLabel(last.action)}
								</span>
								<span class="hidden max-w-40 truncate text-[13px] sm:block">
									<ActorLabel actor={last.actor} />
								</span>
								<RelativeTime iso={last.at} class="w-24 shrink-0 text-right text-[13px]" />
							{:else}
								{m.today_changed_none()}
							{/if}
						</li>
					{/if}
				</ul>
			{/if}
		</Card>
	{/if}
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
		{#if r.detail}
			<!-- What will happen, from the server (a time, a login, the start of a query): plain text. -->
			<pre
				class="mt-4 max-h-64 overflow-auto rounded-md border border-line bg-sheet p-3 font-mono text-[13px] leading-5 break-words whitespace-pre-wrap">{r.detail}</pre>
		{/if}
		{#if isRetryApproval(approval.action)}
			<p class="mt-4 text-[13px] text-gray-11">{m.approvals_retry_note()}</p>
		{/if}
		{#snippet footer()}
			{#if leaving.has(approval.id)}
				{@render approved(approval.id)}
			{:else}
				{@render decide(approval)}
			{/if}
		{/snippet}
	</Inspector>
{:else if openEvent}
	{@const detail = auditDetail(openEvent)}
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
