<script lang="ts">
	import { toastFailure } from '#lib/components/common/failure-toast.js';
	import { keys } from '#lib/api/keys.js';
	import { queryClient } from '#lib/api/query-client.js';
	import type { Session } from '#lib/api/types.js';
	import Card from '#lib/components/common/Card.svelte';
	import PageHeader from '#lib/components/common/PageHeader.svelte';
	import QueryError from '#lib/components/common/QueryError.svelte';
	import RelativeTime from '#lib/components/common/RelativeTime.svelte';
	import RowsSkeleton from '#lib/components/common/RowsSkeleton.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { revokeSession, sessionsQuery } from '#lib/features/account/api.js';
	import { describeAgent } from '#lib/features/account/agent.js';
	import { formatNumber } from '#lib/i18n/format.js';
	import { m } from '#lib/paraglide/messages.js';
	import { createQuery } from '@tanstack/svelte-query';
	import { toast } from 'svelte-sonner';

	const sessions = createQuery(() => sessionsQuery());

	/** Optimistic: the row disappears at once and comes back if the request fails. */
	async function revoke(session: Session) {
		const previous = queryClient.getQueryData<Session[]>(keys.sessions);
		queryClient.setQueryData<Session[]>(keys.sessions, (list) =>
			list?.filter((s) => s.id !== session.id)
		);
		try {
			await revokeSession(session.id);
			toast.success(m.sessions_revoked());
		} catch (error) {
			queryClient.setQueryData(keys.sessions, previous);
			toastFailure(error);
		}
	}
</script>

<PageHeader title={m.nav_sessions()} />

{#if sessions.isPending}
	<RowsSkeleton rows={3} columns={3} />
{:else if sessions.isError}
	<QueryError error={sessions.error} retry={() => sessions.refetch()} />
{:else}
	<Card
		title={m.nav_sessions()}
		count={formatNumber((sessions.data ?? []).length)}
		flush
		class="max-w-3xl"
	>
		<ul class="rows">
			{#each sessions.data ?? [] as session (session.id)}
				<li class="row flex-wrap gap-x-4 gap-y-1 py-3">
					<div class="grid min-w-0 flex-1 gap-0.5">
						<p class="flex items-center gap-2 font-medium">
							<span class="truncate">{describeAgent(session.user_agent)}</span>
							{#if session.current}
								<span class="flex shrink-0 items-center gap-1.5 text-[13px] font-normal">
									<span class="dot text-moss" aria-hidden="true"></span>{m.sessions_current()}
								</span>
							{/if}
						</p>
						<p class="text-sm text-gray-11">
							{#if session.ip}<span class="mr-3 font-mono text-[13px]">{session.ip}</span>{/if}
							{m.sessions_last_seen()}
							<RelativeTime iso={session.last_seen_at} class="mr-3" />{m.sessions_started()}
							<RelativeTime iso={session.created_at} />
						</p>
					</div>
					{#if !session.current}
						<Button
							variant="ghost"
							size="sm"
							class="text-danger-text"
							onclick={() => revoke(session)}
						>
							{m.action_revoke()}
						</Button>
					{/if}
				</li>
			{/each}
		</ul>
	</Card>
{/if}
