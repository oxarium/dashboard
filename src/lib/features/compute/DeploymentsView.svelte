<script lang="ts">
	import Card from '#lib/components/common/Card.svelte';
	import { formatNumber } from '#lib/i18n/format.js';
	import { toastFailure } from '#lib/components/common/failure-toast.js';
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import { queryClient } from '#lib/api/query-client.js';
	import ActorLabel from '#lib/components/common/ActorLabel.svelte';
	import ConfirmDialog from '#lib/components/common/ConfirmDialog.svelte';
	import EmptyState from '#lib/components/common/EmptyState.svelte';
	import QueryError from '#lib/components/common/QueryError.svelte';
	import RelativeTime from '#lib/components/common/RelativeTime.svelte';
	import RowsSkeleton from '#lib/components/common/RowsSkeleton.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import StatusBadge from '#lib/features/fleet/StatusBadge.svelte';
	import { useShell } from '#lib/features/shell/context.svelte.js';
	import { m } from '#lib/paraglide/messages.js';
	import { withQuery } from '#lib/routes.js';
	import type { ResolvedPathname } from '$app/types';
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
	import GoneInspector from '#lib/components/common/GoneInspector.svelte';
	import DeploymentInspector from './DeploymentInspector.svelte';
	import DeployStages from './DeployStages.svelte';
	import {
		deploymentFailure,
		deploymentStatusView,
		deploymentTitle,
		imagesText,
		shortSha
	} from './status';

	/**
	 * Every deployment of the environment, newest first; the one that runs is marked. The open
	 * one is in the address (`?open=`) and shown beside the list.
	 */
	let {
		environmentId,
		environmentName,
		production
	}: { environmentId: string; environmentName: string; production: boolean } = $props();

	const shell = useShell();
	const deployments = createInfiniteQuery(() => deploymentsQuery(environmentId));
	const services = createQuery(() => servicesQuery(environmentId));
	const list = $derived(deployments.data?.pages.flatMap((each) => each.data) ?? []);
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

	const here = $derived(page.url.pathname as ResolvedPathname);
	const openId = $derived(page.url.searchParams.get('open'));
	const selected = $derived(openId ? (list.find((d) => d.id === openId) ?? null) : null);
	const close = () => goto(here, { reset: false });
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
		void close();
		await refresh();
	}

	async function cancel(deployment: Deployment) {
		try {
			await cancelDeployment(deployment.id);
			toast.success(m.compute_deploy_canceled({ number: deployment.number }));
			await refresh();
			void queryClient.invalidateQueries({ queryKey: computeKeys.deployment(deployment.id) });
		} catch (error) {
			toastFailure(error);
		}
	}
</script>

<Card
	title={m.compute_tab_deployments()}
	count={list.length ? formatNumber(list.length) : undefined}
	flush
>
	{#if deployments.isPending}
		<div class="px-5"><RowsSkeleton rows={4} columns={3} /></div>
	{:else if deployments.isError}
		<div class="p-5">
			<QueryError error={deployments.error} retry={() => deployments.refetch()} />
		</div>
	{:else if list.length === 0}
		<div class="px-5 py-2"><EmptyState title={m.compute_deploy_empty()} /></div>
	{:else}
		<ul class="rows" aria-label={m.compute_tab_deployments()}>
			{#each list as deployment (deployment.id)}
				{@const failure = deploymentFailure(deployment.status_message, shell.cloud)}
				{@const active = IN_FLIGHT.has(deployment.status)}
				<li class="row gap-x-4 text-[13px]">
					<a
						href={withQuery(here, { open: deployment.id })}
						data-row
						data-sveltekit-reset="false"
						aria-current={openId === deployment.id ? 'true' : undefined}
						class="flex min-w-0 flex-1 flex-wrap items-baseline gap-x-3 self-stretch py-2.5 outline-none focus-visible:underline focus-visible:underline-offset-4"
					>
						<span class="flex max-w-full min-w-0 items-baseline gap-x-3">
							<span class="w-9 shrink-0 font-mono text-gray-11">#{deployment.number}</span>
							<span class="min-w-0 truncate text-sm font-medium">{titleOf(deployment)}</span>
						</span>
						<span class="flex items-baseline gap-x-3 max-sm:w-full max-sm:pl-12">
							{#if deployment.git?.sha}
								<span class="font-mono text-gray-11">{shortSha(deployment.git.sha)}</span>
							{/if}
							{#if deployment.git?.branch}
								<span class="max-w-40 truncate font-mono text-gray-11">
									{deployment.git.branch}
								</span>
							{/if}
						</span>
						{#if active}
							<DeployStages
								status={deployment.status}
								source={deployment.source.type}
								class="w-full max-w-xs pt-1 pl-12"
							/>
							{#if deployment.awaited_images}
								<span class="text-gray-11 tabular-nums">
									{imagesText(deployment.awaited_images)}
								</span>
							{/if}
						{:else if failure}
							<span class="w-full pl-12 text-danger-text">{failure}</span>
						{/if}
					</a>
					<span class="max-w-40 truncate text-gray-11 max-md:hidden">
						<ActorLabel actor={deployment.created_by} />
					</span>
					{#if live.has(deployment.id)}
						<span class="inline-flex items-center whitespace-nowrap sm:w-20">
							<span class="hang dot text-moss" aria-hidden="true"></span>
							{m.compute_deploy_live()}
						</span>
					{:else if deployment.status !== 'ready'}
						<StatusBadge hang view={deploymentStatusView(deployment.status)} class="sm:w-20" />
					{:else}
						<span class="w-20 max-sm:hidden"></span>
					{/if}
					<RelativeTime iso={deployment.created_at} class="w-20 shrink-0 text-right text-gray-11" />
				</li>
			{/each}
		</ul>
		{#if deployments.hasNextPage}
			<div class="flex justify-center border-t border-line px-5 py-3">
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
</Card>

{#if selected}
	{#key selected.id}
		<DeploymentInspector
			deployment={selected}
			title={titleOf(selected)}
			live={live.has(selected.id)}
			serving={live.size > 0}
			newest={list[0]?.id === selected.id}
			canRollback={canRollback(selected)}
			canPromote={canPromote(selected)}
			onrollback={(deployment) => ask('rollback', deployment)}
			onpromote={(deployment) => ask('promote', deployment)}
			oncancel={cancel}
			onstarted={async ({ id }) => {
				await refresh();
				void goto(withQuery(here, { open: id }), { reset: false });
			}}
			onclose={close}
		/>
	{/key}
{:else if openId && deployments.isSuccess && !deployments.hasNextPage}
	<GoneInspector onclose={close} />
{/if}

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
