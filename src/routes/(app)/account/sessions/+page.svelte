<script lang="ts">
	import { describeError } from '#lib/api/errors.js';
	import { keys } from '#lib/api/keys.js';
	import { queryClient } from '#lib/api/query-client.js';
	import type { Session } from '#lib/api/types.js';
	import PageHeader from '#lib/components/common/PageHeader.svelte';
	import QueryError from '#lib/components/common/QueryError.svelte';
	import RelativeTime from '#lib/components/common/RelativeTime.svelte';
	import RowsSkeleton from '#lib/components/common/RowsSkeleton.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { revokeSession, sessionsQuery } from '#lib/features/account/api.js';
	import { describeAgent } from '#lib/features/account/agent.js';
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
			toast.error(describeError(error));
		}
	}
</script>

<PageHeader title={m.nav_sessions()} />

{#if sessions.isPending}
	<RowsSkeleton rows={3} columns={3} />
{:else if sessions.isError}
	<QueryError error={sessions.error} retry={() => sessions.refetch()} />
{:else}
	<ul class="max-w-3xl divide-y overflow-hidden rounded-xl border bg-surface">
		{#each sessions.data ?? [] as session (session.id)}
			<li class="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3">
				<div class="grid min-w-0 flex-1 gap-0.5">
					<p class="flex items-center gap-2 font-medium">
						<span class="truncate">{describeAgent(session.user_agent)}</span>
						{#if session.current}
							<span
								class="rounded-md border border-success-text/30 bg-success-subtle px-1.5 text-xs font-medium text-success-text"
							>
								{m.sessions_current()}
							</span>
						{/if}
					</p>
					<p class="text-sm text-gray-11">
						{#if session.ip}<span class="font-mono text-[12.5px]">{session.ip}</span> ·
						{/if}
						{m.sessions_last_seen()}
						<RelativeTime iso={session.last_seen_at} /> · {m.sessions_started()}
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
{/if}
