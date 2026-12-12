<script lang="ts">
	import { describeError } from '#lib/api/errors.js';
	import { queryClient } from '#lib/api/query-client.js';
	import ActorLabel from '#lib/components/common/ActorLabel.svelte';
	import ConfirmDialog from '#lib/components/common/ConfirmDialog.svelte';
	import EmptyState from '#lib/components/common/EmptyState.svelte';
	import QueryError from '#lib/components/common/QueryError.svelte';
	import RelativeTime from '#lib/components/common/RelativeTime.svelte';
	import RowsSkeleton from '#lib/components/common/RowsSkeleton.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import StatusBadge from '#lib/features/fleet/StatusBadge.svelte';
	import { m } from '#lib/paraglide/messages.js';
	import RocketIcon from '@lucide/svelte/icons/rocket';
	import { createInfiniteQuery, createQuery } from '@tanstack/svelte-query';
	import { toast } from 'svelte-sonner';
	import {
		cancelDeployment,
		computeKeys,
		deploymentsQuery,
		IN_FLIGHT,
		promote,
		rollback,
		servicesQuery,
		type Deployment
	} from './api';
	import DeploymentSheet from './DeploymentSheet.svelte';
	import DeployStages from './DeployStages.svelte';
	import { deploymentFailure, deploymentStatusView, deploymentTitle, shortSha } from './status';

	/** Every deployment of the environment, newest first; the one that runs is marked. */
	let {
		environmentId,
		environmentName,
		production
	}: { environmentId: string; environmentName: string; production: boolean } = $props();

	const deployments = createInfiniteQuery(() => deploymentsQuery(environmentId));
	const services = createQuery(() => servicesQuery(environmentId));
	const list = $derived(deployments.data?.pages.flatMap((page) => page.data) ?? []);
	/** What runs now: the deployments whose images the services use. */
	const live = $derived(
		new Set((services.data ?? []).map((s) => s.deployment_id).filter((id) => id !== null))
	);
	const numbers = $derived(new Map(list.map((d) => [d.id, d.number] as const)));
	const titleOf = (deployment: Deployment) =>
		deploymentTitle(deployment, (id) => numbers.get(id) ?? null);

	// When a deployment finishes, the services changed too.
	let moving = false;
	$effect(() => {
		const now = list.some((d) => IN_FLIGHT.has(d.status));
		if (moving && !now)
			void queryClient.invalidateQueries({ queryKey: computeKeys.services(environmentId) });
		moving = now;
	});

	let selected = $state<Deployment | null>(null);
	let sheetOpen = $state(false);
	let confirming = $state<{ kind: 'rollback' | 'promote'; deployment: Deployment } | null>(null);
	let confirmOpen = $state(false);

	const canRollback = (d: Deployment) => d.status === 'ready' && !live.has(d.id);
	const canPromote = (d: Deployment) => !production && d.status === 'ready' && live.has(d.id);
	const refresh = () => queryClient.invalidateQueries({ queryKey: computeKeys.all(environmentId) });

	function ask(kind: 'rollback' | 'promote', deployment: Deployment) {
		confirming = { kind, deployment };
		confirmOpen = true;
	}

	async function confirm() {
		const step = confirming;
		if (!step) return;
		const { number } = step.deployment;
		if (step.kind === 'rollback') {
			await rollback(environmentId, step.deployment.id);
			toast.success(m.compute_deploy_rollback_started({ env: environmentName, number }));
		} else {
			await promote(step.deployment.id);
			toast.success(m.compute_deploy_promote_started({ number }));
		}
		sheetOpen = false;
		await refresh();
	}

	async function cancel(deployment: Deployment) {
		try {
			await cancelDeployment(deployment.id);
			toast.success(m.compute_deploy_canceled({ number: deployment.number }));
			await refresh();
			void queryClient.invalidateQueries({ queryKey: computeKeys.deployment(deployment.id) });
		} catch (error) {
			toast.error(describeError(error));
		}
	}
</script>

{#if deployments.isPending}
	<RowsSkeleton rows={4} columns={3} />
{:else if deployments.isError}
	<QueryError error={deployments.error} retry={() => deployments.refetch()} />
{:else if list.length === 0}
	<EmptyState title={m.compute_deploy_empty()} icon={RocketIcon} />
{:else}
	<ul class="divide-y divide-line overflow-hidden card" aria-label={m.compute_tab_deployments()}>
		{#each list as deployment (deployment.id)}
			{@const failure = deploymentFailure(deployment.status_message)}
			{@const active = IN_FLIGHT.has(deployment.status)}
			<li class="relative">
				<button
					type="button"
					class="grid w-full grid-cols-[3rem_minmax(0,1fr)_auto] items-start gap-x-3 px-4 py-3 text-left transition-colors outline-none hover:bg-gray-2 focus-visible:bg-gray-2 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
					onclick={() => {
						selected = deployment;
						sheetOpen = true;
					}}
				>
					<span class="pt-px font-mono text-[13px] text-gray-11">#{deployment.number}</span>
					<span class="grid min-w-0 gap-1">
						<span class="flex min-w-0 items-center gap-2">
							<span class="truncate text-sm font-medium">{titleOf(deployment)}</span>
							{#if live.has(deployment.id)}
								<span
									class="shrink-0 rounded-full bg-success-subtle px-2 py-px text-xs font-medium text-success-text"
								>
									{m.compute_deploy_live()}
								</span>
							{/if}
						</span>
						<span class="flex min-w-0 flex-wrap items-center gap-x-2 text-[13px] text-gray-11">
							{#if deployment.git?.sha}
								<span class="font-mono text-[12.5px]">{shortSha(deployment.git.sha)}</span>
							{/if}
							{#if deployment.git?.branch}
								<span class="max-w-40 truncate font-mono text-[12.5px]">
									{deployment.git.branch}
								</span>
							{/if}
							<span class="max-sm:hidden"><ActorLabel actor={deployment.created_by} /></span>
						</span>
						{#if active}
							<DeployStages status={deployment.status} class="mt-1.5 max-w-xs" />
						{:else if failure}
							<span class="text-[13px] text-danger-text">{failure}</span>
						{/if}
					</span>
					<span class="grid justify-items-end gap-1">
						<StatusBadge view={deploymentStatusView(deployment.status)} />
						<RelativeTime iso={deployment.created_at} class="text-xs text-gray-11" />
					</span>
				</button>
			</li>
		{/each}
	</ul>
	{#if deployments.hasNextPage}
		<div class="mt-4 flex justify-center">
			<Button
				variant="outline"
				size="sm"
				disabled={deployments.isFetchingNextPage}
				onclick={() => deployments.fetchNextPage()}
			>
				{deployments.isFetchingNextPage ? m.state_loading() : m.action_load_more()}
			</Button>
		</div>
	{/if}
{/if}

<DeploymentSheet
	bind:open={sheetOpen}
	deployment={selected}
	title={selected ? titleOf(selected) : ''}
	live={selected ? live.has(selected.id) : false}
	canRollback={selected ? canRollback(selected) : false}
	canPromote={selected ? canPromote(selected) : false}
	onrollback={(deployment) => ask('rollback', deployment)}
	onpromote={(deployment) => ask('promote', deployment)}
	oncancel={cancel}
/>

<ConfirmDialog
	bind:open={confirmOpen}
	title={confirming?.kind === 'promote'
		? m.compute_deploy_promote_title({ number: confirming.deployment.number })
		: m.compute_deploy_rollback_title({
				env: environmentName,
				number: confirming?.deployment.number ?? 0
			})}
	description={confirming?.kind === 'promote'
		? m.compute_deploy_promote_body({ env: environmentName })
		: m.compute_deploy_rollback_body()}
	confirmLabel={confirming?.kind === 'promote'
		? m.compute_deploy_promote()
		: m.compute_deploy_rollback()}
	tone="default"
	onConfirm={confirm}
/>
