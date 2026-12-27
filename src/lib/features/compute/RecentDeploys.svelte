<script lang="ts">
	import ActorLabel from '#lib/components/common/ActorLabel.svelte';
	import Card from '#lib/components/common/Card.svelte';
	import RelativeTime from '#lib/components/common/RelativeTime.svelte';
	import RowsSkeleton from '#lib/components/common/RowsSkeleton.svelte';
	import { deploymentsQuery } from '#lib/features/compute/api.js';
	import { deploymentStatusView, shortSha } from '#lib/features/compute/status.js';
	import StatusBadge from '#lib/features/fleet/StatusBadge.svelte';
	import { span } from '#lib/features/today/span.js';
	import { m } from '#lib/paraglide/messages.js';
	import { withQuery } from '#lib/routes.js';
	import type { ResolvedPathname } from '$app/types';
	import { createInfiniteQuery } from '@tanstack/svelte-query';

	/**
	 * The last few deployments, one line each: number, what the commit says, the commit, who,
	 * how long it took, its state, when. A row opens it on the Deployments tab.
	 */
	let {
		environmentId,
		deployments,
		activeId = null,
		count = 5
	}: {
		environmentId: string;
		deployments: ResolvedPathname;
		/** The deployment that serves: its state reads "Live". */
		activeId?: string | null;
		count?: number;
	} = $props();

	const list = createInfiniteQuery(() => deploymentsQuery(environmentId));
	const rows = $derived((list.data?.pages[0]?.data ?? []).slice(0, count));
	const LINK =
		'rounded-sm text-[13px] text-gray-11 underline-offset-4 outline-none hover:text-foreground hover:underline focus-visible:ring-2 focus-visible:ring-ring';
</script>

{#if list.isPending}
	<Card title={m.compute_tab_deployments()} flush>
		<div class="px-5"><RowsSkeleton rows={3} /></div>
	</Card>
{:else if rows.length > 0}
	<Card title={m.compute_tab_deployments()} flush>
		{#snippet actions()}
			<a href={deployments} class={LINK}>{m.compute_all_deployments()}</a>
		{/snippet}
		<ul class="rows" data-testid="recent-deploys">
			{#each rows as one (one.id)}
				{@const sha = shortSha(one.git?.sha)}
				{@const took =
					one.started_at && one.finished_at
						? span(Date.parse(one.finished_at) - Date.parse(one.started_at))
						: null}
				<!-- On a phone what was deployed has the first line, its state and time the second. -->
				<li class="row min-h-11 text-[13px] max-sm:flex-wrap">
					<a
						href={withQuery(deployments, { open: one.id })}
						class="flex min-w-0 flex-1 items-baseline gap-2 self-stretch py-2.5 outline-none focus-visible:underline focus-visible:underline-offset-4 max-sm:basis-full max-sm:pt-1 max-sm:pb-0.5"
					>
						<span class="shrink-0 font-medium tabular-nums">#{one.number}</span>
						<span class="min-w-0 truncate">{one.git?.message?.split('\n')[0] ?? ''}</span>
						{#if sha}<code class="shrink-0 font-mono text-xs text-gray-11">{sha}</code>{/if}
					</a>
					<span class="hidden w-28 shrink-0 truncate text-gray-11 md:block">
						<ActorLabel actor={one.created_by} />
					</span>
					<span class="hidden w-14 shrink-0 text-right text-gray-11 tabular-nums lg:block">
						{took ?? ''}
					</span>
					<span class="flex w-24 shrink-0">
						<StatusBadge
							view={one.id === activeId
								? { tone: 'success', label: m.compute_deploy_live() }
								: deploymentStatusView(one.status)}
						/>
					</span>
					<RelativeTime
						iso={one.created_at}
						class="w-20 shrink-0 text-right text-gray-11 tabular-nums max-sm:ml-auto"
					/>
				</li>
			{/each}
		</ul>
	</Card>
{/if}
