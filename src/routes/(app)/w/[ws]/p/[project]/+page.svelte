<script lang="ts">
	import { toastFailure } from '#lib/components/common/failure-toast.js';
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import type { ResolvedPathname } from '$app/types';
	import type { Approval, AuditEvent } from '#lib/api/types.js';
	import ActorLabel from '#lib/components/common/ActorLabel.svelte';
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
	import { needsOf, needTone, type Need } from '#lib/features/today/model.js';
	import { dateTime, formatNumber } from '#lib/i18n/format.js';
	import { m } from '#lib/paraglide/messages.js';
	import { to, withQuery } from '#lib/routes.js';
	import { cn } from '#lib/utils.js';
	import CheckIcon from '@lucide/svelte/icons/check';
	import { createInfiniteQuery, createQuery } from '@tanstack/svelte-query';
	import { onDestroy } from 'svelte';
	import { SvelteMap } from 'svelte/reactivity';
	import type { PageProps } from './$types';

	/**
	 * Today: what needs you, then what changed. The vital line above (the shell draws it) is the
	 * page's headline. A row acts where it is; choosing one opens it beside the list, and the
	 * address holds which (`?open=`).
	 */
	let { data }: PageProps = $props();
	const shell = useShell();
	const ws = $derived(shell.workspace!);
	const project = $derived(shell.project!);
	const env = $derived(shell.environment);
	const admin = $derived(shell.can('admin'));
	const developer = $derived(shell.can('developer'));
	const here = $derived(to.project(ws.slug, project.id));

	// The same requests as the vital line: asked once, answered from the cache.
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
	{#if object}<code class={CODE}>{object}</code>{/if}
{/snippet}

{#snippet decide(approval: Approval)}
	<Button size="sm" onclick={() => approveSoon(approval)}>{m.approvals_approve()}</Button>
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

<!-- svelte-ignore a11y_no_static_element_interactions (arrow keys between the rows; each row is a link) -->
<div class="grid max-w-3xl gap-10" {onkeydown}>
	<h1 class="sr-only">{m.nav_today()}</h1>

	<section aria-labelledby="today-needs">
		<h2 id="today-needs" class="flex items-baseline gap-2 pb-2 text-lg font-semibold">
			{m.today_needs()}
			{#if needs.length > 0}
				<span class="font-normal text-gray-11">{formatNumber(needs.length)}</span>
			{/if}
		</h2>
		{#if summary.isError}
			<QueryError error={summary.error} retry={() => summary.refetch()} />
		{:else if !settled}
			<!-- Holds the room of the calm answer (one row), so the list below does not jump. -->
			<RowsSkeleton rows={1} columns={1} />
		{:else}
			<ul class="rows">
				{#each needs as need (need.id)}
					{@const waiting = needTone(need) === 'waiting'}
					<li class="row">
						<span class={cn('hang dot', waiting ? 'text-amber' : 'text-red')} aria-hidden="true"
						></span>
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
							<span class="hidden max-w-40 truncate text-[13px] text-gray-11 sm:block">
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
								<span class={cn('font-medium', !waiting && 'text-danger-text')}>{line.text}</span>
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
					<li class="flex min-h-11 items-center border-b border-line text-gray-11">
						{m.today_needs_none()}
					</li>
				{/if}
			</ul>
		{/if}
	</section>

	<!-- After "Needs you" has its rows, so this heading never moves. -->
	{#if settled}
		<section aria-labelledby="today-changed">
			<div class="flex items-baseline gap-3 pb-2">
				<h2 id="today-changed" class="text-lg font-semibold">{m.today_changed()}</h2>
				{#if admin && shell.has('audit') && events.length > 0}
					<a
						href={to.audit(ws.slug)}
						class="ml-auto rounded-sm text-[13px] text-gray-11 underline-offset-4 outline-none hover:text-foreground hover:underline focus-visible:ring-2 focus-visible:ring-ring"
					>
						{m.today_all_changes()}
					</a>
				{/if}
			</div>
			{#if activity.isLoading}
				<RowsSkeleton rows={4} />
			{:else}
				<ul class="rows">
					{#if signups > 0}
						<li class="row">
							<a href={to.projectAuth(ws.slug, project.id)} data-row class={MAIN}>
								{m.today_signups({ count: formatNumber(signups) })}
							</a>
						</li>
					{/if}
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
								<span>{actionLabel(event.action)}</span>
								{#if event.resource?.name}<code class={CODE}>{event.resource.name}</code>{/if}
								{#if detail}<span class="text-gray-11">{detail}</span>{/if}
							</a>
							<span class="hidden max-w-40 truncate text-[13px] text-gray-11 sm:block">
								<ActorLabel actor={event.actor} />
							</span>
							<RelativeTime
								iso={event.occurred_at}
								class="w-24 shrink-0 text-right text-[13px] text-gray-11"
							/>
						</li>
					{/each}
					{#if events.length === 0 && signups === 0}
						{@const last = summary.data?.last_activity}
						<li class="flex min-h-11 items-center gap-x-4 border-b border-line text-gray-11">
							{#if last}
								<span class="min-w-0 flex-1 text-foreground">{actionLabel(last.action)}</span>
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
		</section>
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
