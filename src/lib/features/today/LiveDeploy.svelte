<script lang="ts">
	import ActorLabel from '#lib/components/common/ActorLabel.svelte';
	import RelativeTime from '#lib/components/common/RelativeTime.svelte';
	import Card from '#lib/components/common/Card.svelte';
	import RowsSkeleton from '#lib/components/common/RowsSkeleton.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { deploymentsQuery, type Deployment } from '#lib/features/compute/api.js';
	import { deploymentStatusView, shortSha } from '#lib/features/compute/status.js';
	import StatusBadge from '#lib/features/fleet/StatusBadge.svelte';
	import { m } from '#lib/paraglide/messages.js';
	import { withQuery } from '#lib/routes.js';
	import type { ResolvedPathname } from '$app/types';
	import GitBranchIcon from '@lucide/svelte/icons/git-branch';
	import GitCommitIcon from '@lucide/svelte/icons/git-commit-horizontal';
	import { createInfiniteQuery } from '@tanstack/svelte-query';
	import { span } from './span';

	/**
	 * The deployment that serves the app: its commit in words, the commit and branch, who shipped
	 * it, when and how long it took, and its logs one click away. A newer one still on its way
	 * (or failed) says so on the same card, since that is what the person pushed last.
	 */
	let {
		environmentId,
		activeId,
		deployments
	}: {
		environmentId: string;
		/** The deployment that serves, from the project summary. */
		activeId: string | null;
		/** The Deployments tab: a deployment opens there (`?open=`). */
		deployments: ResolvedPathname;
	} = $props();

	const list = createInfiniteQuery(() => deploymentsQuery(environmentId));
	const all = $derived(list.data?.pages[0]?.data ?? []);
	const live = $derived(all.find((one) => one.id === activeId) ?? null);
	const latest = $derived(all[0] ?? null);
	const newer = $derived(latest && live && latest.id !== live.id ? latest : null);

	const took = (one: Deployment) =>
		one.started_at && one.finished_at
			? span(Date.parse(one.finished_at) - Date.parse(one.started_at))
			: null;
	const logs = (one: Deployment) => withQuery(deployments, { open: one.id });
</script>

{#if list.isPending}
	<Card title={m.today_live_deploy()} flush>
		<div class="px-5"><RowsSkeleton rows={2} columns={1} /></div>
	</Card>
{:else if live}
	<Card title={m.today_live_deploy()} flush>
		{@const sha = shortSha(live.git?.sha)}
		{@const message = live.git?.message?.split('\n')[0]}
		{@const duration = took(live)}
		<div class="grid gap-3 px-5 py-4" data-testid="today-deploy">
			<div class="flex items-start gap-3">
				<div class="min-w-0 flex-1">
					<p class="truncate text-[15px] font-medium">
						{message ?? `#${live.number}`}
					</p>
					<p
						class="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px] text-gray-11 tabular-nums"
					>
						{#if message}
							<span class="font-medium text-foreground">#{live.number}</span>
						{/if}
						{#if sha}
							<span class="inline-flex items-center gap-1">
								<GitCommitIcon class="size-3.5" aria-hidden="true" />
								<code class="font-mono text-xs">{sha}</code>
							</span>
						{/if}
						{#if live.git?.branch}
							<span class="inline-flex items-center gap-1">
								<GitBranchIcon class="size-3.5" aria-hidden="true" />
								<code class="font-mono text-xs">{live.git.branch}</code>
							</span>
						{/if}
						<span class="max-w-40 truncate"><ActorLabel actor={live.created_by} /></span>
						<RelativeTime iso={live.finished_at ?? live.created_at} />
						{#if duration}<span>{m.today_took({ duration })}</span>{/if}
					</p>
				</div>
				<StatusBadge
					pill
					view={live.status === 'ready'
						? { tone: 'success', label: m.compute_deploy_live() }
						: deploymentStatusView(live.status)}
				/>
				<Button size="sm" variant="outline" href={logs(live)}>{m.today_logs()}</Button>
			</div>
			{#if newer}
				{@const view = deploymentStatusView(newer.status)}
				<a
					href={logs(newer)}
					class="-mx-2 flex items-center gap-3 rounded-md px-2 py-1.5 text-[13px] outline-none hover:bg-gray-3 focus-visible:ring-2 focus-visible:ring-ring"
				>
					<StatusBadge {view} />
					<span class="font-medium">#{newer.number}</span>
					<span class="min-w-0 flex-1 truncate text-gray-11">
						{newer.git?.message?.split('\n')[0] ?? ''}
					</span>
					<RelativeTime iso={newer.created_at} class="shrink-0 text-gray-11" />
				</a>
			{/if}
		</div>
	</Card>
{/if}
