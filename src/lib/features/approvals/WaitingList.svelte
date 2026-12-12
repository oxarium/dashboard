<script lang="ts">
	import type { Approval } from '#lib/api/types.js';
	import ActorLabel from '#lib/components/common/ActorLabel.svelte';
	import RelativeTime from '#lib/components/common/RelativeTime.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Skeleton } from '#lib/components/ui/skeleton/index.js';
	import { m } from '#lib/paraglide/messages.js';
	import type { ResolvedPathname } from '$app/types';
	import ArrowRightIcon from '@lucide/svelte/icons/arrow-right';
	import CheckIcon from '@lucide/svelte/icons/check';
	import { approvalActionLabel } from './actions';

	/**
	 * What waits for an admin, oldest request last, with the way to the review page. `approvals`
	 * is `undefined` while loading. `project`: also say which project (the workspace's list).
	 */
	let {
		approvals,
		href,
		project = false,
		headingId
	}: {
		approvals: Approval[] | undefined;
		href: ResolvedPathname;
		project?: boolean;
		headingId: string;
	} = $props();
</script>

<section aria-labelledby={headingId} class="min-w-0">
	<div class="mb-3 flex min-h-7 items-center gap-2">
		<h2 id={headingId} class="text-base font-semibold">{m.overview_waiting()}</h2>
		{#if approvals && approvals.length > 0}
			<span
				class="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-warning-subtle px-1.5 text-xs font-semibold text-warning-text tabular-nums ring-1 ring-warning-line"
			>
				{approvals.length}
			</span>
		{/if}
	</div>
	{#if !approvals}
		<div class="grid gap-3 card p-4" aria-busy="true">
			<Skeleton class="h-4 w-3/4" /><Skeleton class="h-3.5 w-1/2" />
		</div>
	{:else if approvals.length === 0}
		<p class="flex items-center justify-center gap-2 hollow px-4 py-6 text-sm text-gray-11">
			<CheckIcon class="size-4 text-success-text" aria-hidden="true" />
			{m.approvals_empty()}
		</p>
	{:else}
		<ul class="divide-y divide-line card">
			{#each approvals.slice(0, 4) as approval (approval.id)}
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
						{#if project}
							<span>{approval.resource.project_name}</span>
							<span aria-hidden="true">/</span>
						{/if}
						<span class="font-mono text-[12px]">{approval.resource.environment_name}</span>
						<span aria-hidden="true">·</span>
						<RelativeTime iso={approval.requested_at} />
					</p>
				</li>
			{/each}
			<li class="p-2">
				<Button variant="outline" size="sm" class="w-full" {href}>
					{m.overview_review()}
					<ArrowRightIcon aria-hidden="true" />
				</Button>
			</li>
		</ul>
	{/if}
</section>
