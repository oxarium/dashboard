<script lang="ts">
	import { toastFailure } from '#lib/components/common/failure-toast.js';
	import { hasCode, describeError } from '#lib/api/errors.js';
	import { keys } from '#lib/api/keys.js';
	import { queryClient } from '#lib/api/query-client.js';
	import type { Workspace } from '#lib/api/types.js';
	import ActorLabel from '#lib/components/common/ActorLabel.svelte';
	import Card from '#lib/components/common/Card.svelte';
	import FormError from '#lib/components/common/FormError.svelte';
	import RelativeTime from '#lib/components/common/RelativeTime.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Checkbox } from '#lib/components/ui/checkbox/index.js';
	import ApprovalSummary from '#lib/features/approvals/ApprovalSummary.svelte';
	import RejectDialog from '#lib/features/approvals/RejectDialog.svelte';
	import { approve, reject } from '#lib/features/approvals/api.js';
	import { dateTime, formatNumber } from '#lib/i18n/format.js';
	import { m } from '#lib/paraglide/messages.js';
	import { to } from '#lib/routes.js';
	import { createQuery } from '@tanstack/svelte-query';
	import LoaderIcon from '@lucide/svelte/icons/loader';
	import { toast } from 'svelte-sonner';
	import { cutoverApprovalQuery, importKeys, requestCutover, type Import } from './api';
	import { cutoverPlan, cutoverSteps, errorText, isCutoverError } from './status';

	/**
	 * The way into production: asking (always held for approval), the approval itself (owners
	 * and admins decide here or in Approvals), the cutover running, and what it wrote.
	 */
	let {
		item,
		workspace,
		canRequest,
		canApprove
	}: { item: Import; workspace: Workspace; canRequest: boolean; canApprove: boolean } = $props();

	const plan = $derived(cutoverPlan(item.report));
	const steps = $derived(cutoverSteps(item.report));
	const verificationFailed = $derived(item.report.verification?.passed === false);
	const lastError = $derived(isCutoverError(item) ? item.error : null);
	/** The sessions of the source's users that can come along. */
	const sessions = $derived(item.report.auth?.sessions?.importable ?? 0);
	let keepSessions = $state(true);
	/** What visitors reached at the source and do not reach here. */
	const closed = $derived(
		(item.report.database?.rls?.lost?.tables ?? 0) +
			(item.report.database?.rls?.lost?.functions ?? 0)
	);

	// Owners and admins read the approval (nobody else may); it is also who approved, afterwards.
	const approval = createQuery(() => ({
		...cutoverApprovalQuery(item.approval_id ?? ''),
		enabled:
			canApprove &&
			Boolean(item.approval_id) &&
			['awaiting_approval', 'cutover_queued', 'cutting_over'].includes(item.state)
	}));
	// A decision made elsewhere: the import moved on, so the approval did too. Once per change of
	// state, not on every poll.
	const moved = $derived(
		canApprove && item.approval_id && item.state !== 'awaiting_approval'
			? `${item.approval_id}/${item.state}`
			: ''
	);
	$effect(() => {
		const [approvalId] = moved.split('/');
		if (approvalId) void queryClient.invalidateQueries({ queryKey: ['approval', approvalId] });
	});

	let asking = $state(false);
	let askError = $state<string | undefined>();
	let authOff = $state(false);

	function refresh() {
		void queryClient.invalidateQueries({ queryKey: importKeys.detail(item.id) });
		void queryClient.invalidateQueries({ queryKey: importKeys.list(item.project_id) });
		void queryClient.invalidateQueries({ queryKey: keys.approvalsAll(workspace.id) });
		void queryClient.invalidateQueries({ queryKey: keys.summary(workspace.id) });
	}

	async function ask() {
		if (asking) return;
		asking = true;
		askError = undefined;
		authOff = false;
		try {
			const filed = await requestCutover(item.id, keepSessions);
			queryClient.setQueryData<Import>(importKeys.detail(item.id), (current) =>
				current
					? { ...current, state: 'awaiting_approval', approval_id: filed.id, error: null }
					: current
			);
			queryClient.setQueryData(['approval', filed.id], filed);
			toast.success(m.import_cutover_requested_toast());
			refresh();
		} catch (error) {
			if (hasCode(error, 'auth_disabled')) authOff = true;
			else {
				askError = describeError(error);
				if (hasCode(error, 'import_not_ready')) refresh();
			}
		} finally {
			asking = false;
		}
	}

	let deciding = $state(false);
	let rejectOpen = $state(false);

	async function decide(kind: 'approve' | 'reject', note = '') {
		if (!item.approval_id || deciding) return;
		deciding = true;
		try {
			const decided =
				kind === 'approve' ? await approve(item.approval_id) : await reject(item.approval_id, note);
			queryClient.setQueryData(['approval', decided.id], decided);
			toast.success(
				decided.status === 'approved'
					? m.import_cutover_approved_toast()
					: m.import_cutover_rejected_toast()
			);
			refresh();
		} catch (error) {
			toastFailure(error);
			refresh();
		} finally {
			deciding = false;
		}
	}
</script>

<Card title={m.import_cutover()}>
	<div class="grid gap-4">
		{#if item.state === 'ready'}
			{#if lastError}
				<div class="notice notice-danger grid gap-1.5 text-sm" role="alert">
					<p class="font-medium">{m.import_cutover_stopped()}</p>
					<p>{errorText(lastError.code, true)}</p>
					{#if lastError.message}
						<p class="font-mono text-[12.5px] break-words text-gray-11">{lastError.message}</p>
					{/if}
					{#if steps.taken_back}
						<p>
							{m.import_cutover_taken_back({
								count: formatNumber(steps.taken_back.accounts),
								stay: formatNumber(steps.taken_back.still_here)
							})}
						</p>
					{/if}
				</div>
			{/if}
			<p class="max-w-prose text-sm">{m.import_cutover_lead()}</p>
			<div class="grid gap-1.5 text-sm">
				<p class="font-medium">{m.import_cutover_will()}</p>
				<ul class="grid gap-1" aria-label={m.import_cutover_will()}>
					{#if plan.tables !== null}
						<li>
							{m.import_plan_database({
								tables: formatNumber(plan.tables),
								rows: formatNumber(plan.rows ?? 0)
							})}
						</li>
					{/if}
					{#if plan.users !== null}
						<li>{m.import_plan_users({ count: formatNumber(plan.users) })}</li>
					{/if}
					{#if plan.variables !== null}
						<li>{m.import_plan_variables({ count: formatNumber(plan.variables) })}</li>
					{/if}
					{#if plan.domains !== null}
						<li>{m.import_plan_domains({ count: formatNumber(plan.domains) })}</li>
					{/if}
				</ul>
			</div>
			{#if sessions > 0 && canRequest}
				<label class="flex w-fit cursor-pointer items-center gap-3 text-sm font-medium">
					<Checkbox bind:checked={keepSessions} />
					{m.import_keep_sessions()}
				</label>
			{/if}
			{#if verificationFailed}
				<p class="notice text-sm">
					{m.import_cutover_verification_failed()}
				</p>
			{/if}
			{#if item.expires_at}
				<p class="text-sm text-gray-11">
					{m.import_expires_on({ date: dateTime(item.expires_at) })}
					(<RelativeTime iso={item.expires_at} />).
					{m.import_expires_note()}
				</p>
			{/if}
			{#if authOff}
				<div class="notice notice-danger grid gap-1.5 text-sm" role="alert">
					<p class="text-danger-text">{m.import_error_auth_disabled()}</p>
					<a class="font-medium underline" href={to.workspaceAuth(workspace.slug)}>
						{m.import_open_signin_settings()}
					</a>
				</div>
			{/if}
			<FormError message={askError} />
			{#if canRequest}
				<div>
					<Button onclick={ask} disabled={asking}>
						{asking
							? m.state_working()
							: lastError
								? m.import_cutover_ask_again()
								: m.import_cutover_ask()}
					</Button>
				</div>
			{:else}
				<p class="text-sm text-gray-11">{m.import_cutover_developer_only()}</p>
			{/if}
		{:else if item.state === 'awaiting_approval'}
			<div class="notice grid gap-1.5 text-sm" role="status">
				<p class="font-medium">{m.import_cutover_held()}</p>
				<p>{m.import_cutover_held_note()}</p>
			</div>
			{#if canApprove && approval.data}
				{@const pending = approval.data.status === 'pending'}
				<div class="grid gap-3 rounded-lg border border-line px-4 py-3">
					<ApprovalSummary approval={approval.data} workspace={workspace.slug} />
					{#if pending}
						<p class="text-[13px] text-gray-11">
							{m.approvals_expires()}
							<RelativeTime iso={approval.data.expires_at} />
						</p>
						<div class="flex flex-wrap items-center gap-2">
							<Button onclick={() => decide('approve')} disabled={deciding}>
								{m.import_cutover_approve()}
							</Button>
							<Button variant="outline" onclick={() => (rejectOpen = true)} disabled={deciding}>
								{m.approvals_reject()}
							</Button>
							<a
								class="ml-auto text-sm text-gray-11 hover:underline"
								href={to.approvals(workspace.slug)}
							>
								{m.import_cutover_all_approvals()}
							</a>
						</div>
					{/if}
				</div>
				<RejectDialog
					bind:open={rejectOpen}
					keyName={null}
					onconfirm={(note) => decide('reject', note)}
				/>
			{:else if canApprove && approval.isError}
				<p class="text-sm text-gray-11">
					<a class="underline" href={to.approvals(workspace.slug)}>
						{m.import_cutover_open_approvals()}
					</a>
				</p>
			{:else if !canApprove}
				<p class="text-sm text-gray-11">{m.import_cutover_wait_for_admin()}</p>
			{/if}
		{:else if item.state === 'cutover_queued' || item.state === 'cutting_over'}
			<div class="grid gap-1.5 rounded-lg bg-gray-2 px-4 py-3 text-sm" role="status">
				<p class="flex items-center gap-2 font-medium">
					<LoaderIcon class="size-4 shrink-0 motion-safe:animate-spin" aria-hidden="true" />
					{item.state === 'cutover_queued' ? m.import_cutover_queued() : m.import_cutover_running()}
				</p>
				{#if approval.data?.decided_by}
					<p class="text-gray-11">
						{m.import_cutover_approved_by()}
						<ActorLabel actor={approval.data.decided_by} />
					</p>
				{/if}
				<p class="text-gray-11">{m.import_cutover_running_note()}</p>
			</div>
		{:else if item.state === 'completed'}
			<div class="notice notice-ok grid gap-2" role="status">
				<p class="font-medium">
					{m.import_cutover_done()}
				</p>
				<ul class="grid gap-1" aria-label={m.import_cutover_wrote()}>
					{#if steps.database}
						<li>
							{m.import_done_database({
								tables: formatNumber(steps.database.tables),
								rows: formatNumber(steps.database.rows)
							})}
						</li>
					{/if}
					{#if steps.users}
						<li>
							{m.import_done_users({
								inserted: formatNumber(steps.users.inserted),
								existing: formatNumber(steps.users.existing)
							})}
						</li>
					{/if}
					{#if steps.sessions}
						<li>
							{steps.sessions.wanted
								? m.import_done_sessions({ count: formatNumber(steps.sessions.written) })
								: m.import_done_sessions_left()}
						</li>
					{/if}
					{#if steps.variables}
						<li>
							{m.import_done_variables({ count: formatNumber(steps.variables.written.length) })}
							{#if steps.variables.written.length > 0}
								<span class="font-mono text-[12.5px]">{steps.variables.written.join(', ')}</span>
							{/if}
						</li>
					{/if}
					{#if steps.domains}
						<li>
							{m.import_done_domains({ count: formatNumber(steps.domains.added.length) })}
							{#if steps.domains.added.length > 0}
								<span class="font-mono text-[12.5px]">{steps.domains.added.join(', ')}</span>
							{/if}
						</li>
					{/if}
				</ul>
			</div>
			<div class="grid gap-1 text-sm">
				<p class="font-medium">{m.import_next_title()}</p>
				<ul class="grid gap-1 text-gray-11">
					{#if item.sources.includes('vercel')}
						<li>{m.import_next_deploy()}</li>
						<li>{m.import_next_dns()}</li>
					{/if}
					{#if item.sources.includes('supabase')}
						{#if !item.report.database?.rls?.carried}
							<li>{m.import_next_rls()}</li>
						{:else if closed > 0}
							<li>{m.import_next_closed({ count: formatNumber(closed) })}</li>
						{/if}
						<li>{m.import_next_connection()}</li>
						{#if steps.sessions?.written}
							<li>{m.import_next_address()}</li>
							<li>{m.import_next_pause()}</li>
						{/if}
					{/if}
				</ul>
			</div>
		{/if}
	</div>
</Card>
