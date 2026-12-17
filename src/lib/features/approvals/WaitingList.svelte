<script lang="ts">
	import type { Approval } from '#lib/api/types.js';
	import Card from '#lib/components/common/Card.svelte';
	import ActorLabel from '#lib/components/common/ActorLabel.svelte';
	import RelativeTime from '#lib/components/common/RelativeTime.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Skeleton } from '#lib/components/ui/skeleton/index.js';
	import { m } from '#lib/paraglide/messages.js';
	import type { ResolvedPathname } from '$app/types';
	import { approvalActionLabel } from './actions';

	/**
	 * What waits for an admin, oldest request last, with the way to the review page. `approvals`
	 * is `undefined` while loading. `project`: also say which project (the workspace's list).
	 */
	let {
		approvals,
		href,
		project = false
	}: {
		approvals: Approval[] | undefined;
		href: ResolvedPathname;
		project?: boolean;
	} = $props();
</script>

<Card
	title={m.overview_waiting()}
	count={approvals && approvals.length > 0 ? String(approvals.length) : undefined}
	flush
>
	{#snippet actions()}
		{#if approvals && approvals.length > 0}
			<Button variant="outline" size="sm" {href}>{m.overview_review()}</Button>
		{/if}
	{/snippet}
	{#if !approvals}
		<div class="grid gap-3 p-5" aria-busy="true">
			<Skeleton class="h-4 w-3/4" /><Skeleton class="h-3.5 w-1/2" />
		</div>
	{:else if approvals.length === 0}
		<p class="flex min-h-11 items-center px-5 py-2 text-sm text-gray-11">{m.approvals_empty()}</p>
	{:else}
		<ul class="rows">
			{#each approvals.slice(0, 4) as approval (approval.id)}
				<li class="row grid gap-1 py-3 text-sm">
					<p class="flex flex-wrap items-center gap-x-2 gap-y-1">
						<span class="font-medium">{approvalActionLabel(approval.action)}</span>
						{#if approval.resource.key ?? approval.resource.database_ref}
							<code class="truncate font-mono text-[13px]">
								{approval.resource.key ?? approval.resource.database_ref}
							</code>
						{/if}
					</p>
					<p class="flex flex-wrap items-center gap-x-3 text-[13px] text-gray-11">
						<ActorLabel actor={approval.requested_by} />
						<span class="flex items-center gap-x-1.5">
							{#if project}
								<span>{approval.resource.project_name}</span>
								<span aria-hidden="true">/</span>
							{/if}
							<span class="font-mono text-[13px]">{approval.resource.environment_name}</span>
						</span>
						<RelativeTime iso={approval.requested_at} />
					</p>
				</li>
			{/each}
		</ul>
	{/if}
</Card>
