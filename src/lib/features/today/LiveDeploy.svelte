<script lang="ts">
	import { goto } from '$app/navigation';
	import { queryClient } from '#lib/api/query-client.js';
	import { keys } from '#lib/api/keys.js';
	import ActorLabel from '#lib/components/common/ActorLabel.svelte';
	import RelativeTime from '#lib/components/common/RelativeTime.svelte';
	import Card from '#lib/components/common/Card.svelte';
	import RowsSkeleton from '#lib/components/common/RowsSkeleton.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { computeKeys, deploymentsQuery, type Deployment } from '#lib/features/compute/api.js';
	import { repositoryQuery } from '#lib/features/compute/deploys-api.js';
	import { leftBehind } from '#lib/features/compute/disks.js';
	import FileBesideCode from '#lib/features/compute/FileBesideCode.svelte';
	import { lacking } from '#lib/features/compute/needs.js';
	import { deploymentStatusView, shortSha } from '#lib/features/compute/status.js';
	import StatusBadge from '#lib/features/fleet/StatusBadge.svelte';
	import PushRow from '#lib/features/git/PushRow.svelte';
	import { useShell } from '#lib/features/shell/context.svelte.js';
	import { variablesQuery } from '#lib/features/variables/api.js';
	import { formatNumber } from '#lib/i18n/format.js';
	import { m } from '#lib/paraglide/messages.js';
	import { withQuery } from '#lib/routes.js';
	import type { ResolvedPathname } from '$app/types';
	import GitBranchIcon from '@lucide/svelte/icons/git-branch';
	import GitCommitIcon from '@lucide/svelte/icons/git-commit-horizontal';
	import { createInfiniteQuery, createQuery } from '@tanstack/svelte-query';
	import { span } from './span';

	/**
	 * The deployment that serves the app: its commit in words, the commit and branch, who shipped
	 * it, when and how long it took, and its logs one click away. A newer one still on its way
	 * (or failed) says so on the same card, since that is what the person pushed last.
	 */
	let {
		projectId,
		environmentId,
		activeId,
		deployments,
		variables
	}: {
		projectId: string;
		environmentId: string;
		/** The deployment that serves, from the project summary. */
		activeId: string | null;
		/** The Deployments tab: a deployment opens there (`?open=`). */
		deployments: ResolvedPathname;
		/** Where the environment's variables are set. */
		variables: ResolvedPathname;
	} = $props();

	const list = createInfiniteQuery(() => deploymentsQuery(environmentId));
	const all = $derived(list.data?.pages[0]?.data ?? []);
	const live = $derived(all.find((one) => one.id === activeId) ?? null);
	const latest = $derived(all[0] ?? null);
	const newer = $derived(latest && live && latest.id !== live.id ? latest : null);

	// Built from a repository whose host does not tell of pushes yet: that is the next step.
	const shell = useShell();
	const repository = createQuery(() => ({
		...repositoryQuery(projectId),
		enabled: shell.has('git') && shell.can('admin') && live?.source.type === 'git'
	}));
	const silent = $derived(
		repository.data?.git && !repository.data.git.webhook.last_at ? repository.data.git : null
	);

	// The first one that runs: what the repository's example lists besides is the next step. Later
	// it stands with the variables.
	const first = $derived(all.filter((one) => one.status === 'ready').length === 1);
	const set = createQuery(() => ({
		...variablesQuery(environmentId),
		enabled: first && shell.can('developer') && (live?.needs?.variables.length ?? 0) > 0
	}));
	const suggested = $derived(
		first && set.data ? lacking(live?.needs ?? null, set.data).variables.length : 0
	);

	// Files that the next deployment begins without: while one is on its way it may be too late.
	const beside = $derived(live && !(newer && !newer.finished_at) ? leftBehind(live) : []);
	async function started({ id }: { id: string }) {
		void queryClient.invalidateQueries({ queryKey: computeKeys.all(environmentId) });
		void queryClient.invalidateQueries({ queryKey: keys.projectSummaries(projectId) });
		await goto(withQuery(deployments, { open: id }));
	}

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
		{#each beside as file (file.service_name)}
			<FileBesideCode
				{file}
				deployment={live}
				may={shell.can('developer')}
				onstarted={started}
				class="border-t border-line px-5 py-2.5"
			/>
		{/each}
		{#if suggested > 0}
			<div
				class="flex items-center gap-3 border-t border-line px-5 py-2.5 text-[13px]"
				data-testid="today-suggested"
			>
				<p class="min-w-0 flex-1 font-medium">
					{m.variables_suggested_count({ count: formatNumber(suggested) })}
				</p>
				<Button size="sm" variant="outline" href={variables}>{m.nav_variables()}</Button>
			</div>
		{/if}
		{#if silent}
			<PushRow {projectId} git={silent} admin class="border-t border-line px-5 py-2.5" />
		{/if}
	</Card>
{/if}
