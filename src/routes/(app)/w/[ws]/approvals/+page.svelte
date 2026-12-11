<script lang="ts">
	import { describeError } from '#lib/api/errors.js';
	import { keys } from '#lib/api/keys.js';
	import { dbKeys } from '#lib/features/databases/keys.js';
	import { queryClient } from '#lib/api/query-client.js';
	import type { Approval, ApprovalPage } from '#lib/api/types.js';
	import ActorLabel from '#lib/components/common/ActorLabel.svelte';
	import EmptyState from '#lib/components/common/EmptyState.svelte';
	import PageHeader from '#lib/components/common/PageHeader.svelte';
	import QueryError from '#lib/components/common/QueryError.svelte';
	import RelativeTime from '#lib/components/common/RelativeTime.svelte';
	import RowsSkeleton from '#lib/components/common/RowsSkeleton.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Tabs from '#lib/components/ui/tabs/index.js';
	import ApprovalSummary from '#lib/features/approvals/ApprovalSummary.svelte';
	import RejectDialog from '#lib/features/approvals/RejectDialog.svelte';
	import { decisionToast } from '#lib/features/approvals/actions.js';
	import { approvalsQuery, approve, reject } from '#lib/features/approvals/api.js';
	import { useShell } from '#lib/features/shell/context.svelte.js';
	import { m } from '#lib/paraglide/messages.js';
	import { cn } from '#lib/utils.js';
	import type { InfiniteData } from '@tanstack/svelte-query';
	import { createInfiniteQuery } from '@tanstack/svelte-query';
	import { toast } from 'svelte-sonner';

	const shell = useShell();
	const ws = $derived(shell.workspace!);
	let tab = $state<'pending' | 'history'>('pending');

	const pending = createInfiniteQuery(() => approvalsQuery(ws.id, 'pending'));
	const all = createInfiniteQuery(() => ({ ...approvalsQuery(ws.id), enabled: tab === 'history' }));
	const pendingList = $derived(pending.data?.pages.flatMap((p) => p.data) ?? []);
	const history = $derived(
		(all.data?.pages.flatMap((p) => p.data) ?? []).filter((a) => a.status !== 'pending')
	);

	/** Ids being decided right now: hidden from the pending list (optimistic). */
	let deciding = $state<Set<string>>(new Set());
	const visiblePending = $derived(pendingList.filter((a) => !deciding.has(a.id)));

	async function decide(approval: Approval, kind: 'approve' | 'reject', note = '') {
		deciding = new Set([...deciding, approval.id]);
		try {
			const result =
				kind === 'approve' ? await approve(approval.id) : await reject(approval.id, note);
			queryClient.setQueryData<InfiniteData<ApprovalPage>>(
				keys.approvals(ws.id, 'pending'),
				(data) =>
					data && {
						...data,
						pages: data.pages.map((page) => ({
							...page,
							data: page.data.filter((a) => a.id !== approval.id)
						}))
					}
			);
			toast.success(decisionToast(approval, result.status === 'approved'));
			void queryClient.invalidateQueries({ queryKey: keys.approvalsAll(ws.id) });
			void queryClient.invalidateQueries({ queryKey: keys.summary(ws.id) });
			void queryClient.invalidateQueries({
				queryKey: keys.variables(approval.resource.environment_id)
			});
			void queryClient.invalidateQueries({
				queryKey: keys.environments(approval.resource.project_id)
			});
			if (approval.action.startsWith('database.')) {
				void queryClient.invalidateQueries({
					queryKey: dbKeys.projectDatabases(approval.resource.project_id)
				});
				if (approval.resource.database_id) {
					void queryClient.invalidateQueries({
						queryKey: dbKeys.database(approval.resource.database_id)
					});
				}
			}
		} catch (error) {
			toast.error(describeError(error));
			void queryClient.invalidateQueries({ queryKey: keys.approvalsAll(ws.id) });
		} finally {
			// eslint-disable-next-line svelte/prefer-svelte-reactivity -- copied and reassigned, never mutated in place
			const next = new Set(deciding);
			next.delete(approval.id);
			deciding = next;
		}
	}

	let rejecting = $state<Approval | null>(null);
	let rejectOpen = $state(false);

	const STATUS: Record<Approval['status'], { label: () => string; class: string }> = {
		pending: { label: m.approvals_status_pending, class: 'text-warning-text' },
		approved: { label: m.approvals_status_approved, class: 'text-success-text' },
		rejected: { label: m.approvals_status_rejected, class: 'text-danger-text' },
		expired: { label: m.approvals_status_expired, class: 'text-gray-11' }
	};
</script>

<PageHeader title={m.nav_approvals()} />

<Tabs.Root bind:value={tab}>
	<Tabs.List class="mb-4">
		<Tabs.Trigger value="pending">
			{m.approvals_tab_pending()}
			{#if visiblePending.length > 0}
				<span
					class="ml-1 rounded-full bg-warning-subtle px-1.5 text-xs text-warning-text tabular-nums"
				>
					{visiblePending.length}
				</span>
			{/if}
		</Tabs.Trigger>
		<Tabs.Trigger value="history">{m.approvals_tab_history()}</Tabs.Trigger>
	</Tabs.List>

	<Tabs.Content value="pending">
		{#if pending.isPending}
			<RowsSkeleton rows={3} columns={2} />
		{:else if pending.isError}
			<QueryError error={pending.error} retry={() => pending.refetch()} />
		{:else if visiblePending.length === 0}
			<EmptyState title={m.approvals_empty()} />
		{:else}
			<ul class="divide-y overflow-hidden rounded-xl border bg-surface">
				{#each visiblePending as approval (approval.id)}
					<li class="flex flex-wrap items-center gap-x-4 gap-y-3 px-4 py-3">
						<div class="min-w-0 flex-1"><ApprovalSummary {approval} workspace={ws.slug} /></div>
						<div class="flex items-center gap-2 text-sm text-gray-11">
							<span class="hidden md:inline">
								{m.approvals_expires()}
								<RelativeTime iso={approval.expires_at} />
							</span>
							<Button
								variant="outline"
								size="sm"
								onclick={() => {
									rejecting = approval;
									rejectOpen = true;
								}}
							>
								{m.approvals_reject()}
							</Button>
							<Button size="sm" onclick={() => decide(approval, 'approve')}>
								{m.approvals_approve()}
							</Button>
						</div>
					</li>
				{/each}
			</ul>
			{#if pending.hasNextPage}
				<div class="mt-3 flex justify-center">
					<Button
						variant="outline"
						size="sm"
						disabled={pending.isFetchingNextPage}
						onclick={() => pending.fetchNextPage()}
					>
						{m.action_load_more()}
					</Button>
				</div>
			{/if}
		{/if}
	</Tabs.Content>

	<Tabs.Content value="history">
		{#if all.isPending}
			<RowsSkeleton rows={5} columns={3} />
		{:else if all.isError}
			<QueryError error={all.error} retry={() => all.refetch()} />
		{:else if history.length === 0}
			<EmptyState title={m.approvals_history_empty()} />
		{:else}
			<ul class="divide-y overflow-hidden rounded-xl border bg-surface">
				{#each history as approval (approval.id)}
					<li class="flex flex-wrap items-start gap-x-4 gap-y-2 px-4 py-3">
						<div class="min-w-0 flex-1"><ApprovalSummary {approval} workspace={ws.slug} /></div>
						<div class="grid justify-items-end gap-0.5 text-right text-sm">
							<span class={cn('font-medium', STATUS[approval.status].class)}>
								{STATUS[approval.status].label()}
							</span>
							{#if approval.decided_by}
								<span class="text-gray-11">
									<ActorLabel actor={approval.decided_by} />
									{#if approval.decided_at}· <RelativeTime iso={approval.decided_at} />{/if}
								</span>
							{/if}
						</div>
						{#if approval.note}
							<p class="basis-full rounded-lg bg-gray-2 px-3 py-2 text-sm">{approval.note}</p>
						{/if}
					</li>
				{/each}
			</ul>
			{#if all.hasNextPage}
				<div class="mt-3 flex justify-center">
					<Button
						variant="outline"
						size="sm"
						disabled={all.isFetchingNextPage}
						onclick={() => all.fetchNextPage()}
					>
						{m.action_load_more()}
					</Button>
				</div>
			{/if}
		{/if}
	</Tabs.Content>
</Tabs.Root>

<RejectDialog
	bind:open={rejectOpen}
	keyName={rejecting?.resource.key ?? null}
	onconfirm={(note) => rejecting && decide(rejecting, 'reject', note)}
/>
