<script lang="ts">
	import ActorLabel from '#lib/components/common/ActorLabel.svelte';
	import RelativeTime from '#lib/components/common/RelativeTime.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Sheet from '#lib/components/ui/sheet/index.js';
	import { Skeleton } from '#lib/components/ui/skeleton/index.js';
	import StatusBadge from '#lib/features/fleet/StatusBadge.svelte';
	import { bytes } from '#lib/features/fleet/units.js';
	import { useShell } from '#lib/features/shell/context.svelte.js';
	import { duration } from '#lib/i18n/format.js';
	import { m } from '#lib/paraglide/messages.js';
	import { to } from '#lib/routes.js';
	import GitBranchIcon from '@lucide/svelte/icons/git-branch';
	import GitCommitIcon from '@lucide/svelte/icons/git-commit-horizontal';
	import TriangleAlertIcon from '@lucide/svelte/icons/triangle-alert';
	import { createQuery } from '@tanstack/svelte-query';
	import {
		CANCELLABLE,
		deploymentLogsQuery,
		deploymentQuery,
		IN_FLIGHT,
		type Deployment
	} from './api';
	import DeployStages from './DeployStages.svelte';
	import LogLines from './LogLines.svelte';
	import { buildView, deploymentFailure, deploymentStatusView, shortSha } from './status';

	/** One deployment: how far it got, what it built, what it will do to the database, its output. */
	let {
		open = $bindable(false),
		deployment,
		title,
		live,
		canRollback,
		canPromote,
		onrollback,
		onpromote,
		oncancel
	}: {
		open?: boolean;
		/** From the list; refreshed here while the sheet is open. */
		deployment: Deployment | null;
		title: string;
		live: boolean;
		canRollback: boolean;
		canPromote: boolean;
		onrollback: (deployment: Deployment) => void;
		onpromote: (deployment: Deployment) => void;
		oncancel: (deployment: Deployment) => void;
	} = $props();

	const shell = useShell();
	const developer = $derived(shell.can('developer'));
	const detail = createQuery(() => ({
		...deploymentQuery(deployment?.id ?? ''),
		enabled: open && Boolean(deployment)
	}));
	const current = $derived(
		detail.data && detail.data.id === deployment?.id ? detail.data : deployment
	);
	const moving = $derived(Boolean(current && IN_FLIGHT.has(current.status)));
	// Logs can contain what the app prints: developers and up (compute.md, permissions).
	const logs = createQuery(() => ({
		...deploymentLogsQuery(deployment?.id ?? '', moving),
		enabled: open && Boolean(deployment) && developer
	}));
	const took = $derived(
		current?.finished_at && current.started_at
			? Date.parse(current.finished_at) - Date.parse(current.started_at)
			: null
	);
	const staged = $derived(Boolean(current && (moving || current.status === 'awaiting_approval')));
</script>

<Sheet.Root bind:open>
	<Sheet.Content side="right" class="w-full gap-0 sm:max-w-xl">
		{#if current}
			{@const failure = deploymentFailure(current.status_message)}
			<Sheet.Header class="gap-2 border-b px-5 py-4">
				<Sheet.Title class="flex items-center gap-2 pr-8 text-base">
					<span class="font-mono text-gray-11">#{current.number}</span>
					<span class="truncate">{title}</span>
				</Sheet.Title>
				<Sheet.Description class="flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px]">
					<StatusBadge view={deploymentStatusView(current.status)} />
					{#if live}
						<span
							class="rounded-full bg-success-subtle px-2 py-px text-xs font-medium text-success-text"
						>
							{m.compute_deploy_live()}
						</span>
					{/if}
					{#if current.git?.sha}
						<span class="inline-flex items-center gap-1 font-mono text-[12.5px]">
							<GitCommitIcon class="size-3.5" aria-hidden="true" />{shortSha(current.git.sha)}
						</span>
					{/if}
					{#if current.git?.branch}
						<span class="inline-flex min-w-0 items-center gap-1 font-mono text-[12.5px]">
							<GitBranchIcon class="size-3.5 shrink-0" aria-hidden="true" />
							<span class="truncate">{current.git.branch}</span>
						</span>
					{/if}
					<span class="inline-flex items-center gap-1.5">
						<ActorLabel actor={current.created_by} />
						<RelativeTime iso={current.created_at} />
					</span>
					{#if took !== null}<span class="tabular-nums">{duration(took)}</span>{/if}
				</Sheet.Description>
			</Sheet.Header>

			<div class="grid min-h-0 flex-1 content-start gap-6 overflow-y-auto px-5 py-5">
				{#if staged}
					<DeployStages status={current.status} labels />
				{/if}

				{#if current.status === 'failed'}
					<div
						class="grid gap-2 rounded-xl border border-danger/30 bg-danger-subtle p-3.5 text-sm"
						role="alert"
					>
						<p class="flex items-center gap-2 font-medium text-danger-text">
							<TriangleAlertIcon class="size-4 shrink-0" aria-hidden="true" />
							{failure ?? m.compute_deploy_status_failed()}
						</p>
						{#if current.status_detail}
							<pre
								class="overflow-x-auto rounded-lg bg-card/70 p-2.5 font-mono text-[12.5px] leading-5 whitespace-pre-wrap">{current.status_detail}</pre>
						{/if}
						<p class="text-[13px] text-gray-11">{m.compute_deploy_still_serving()}</p>
					</div>
				{/if}

				{#if current.schema_newer}
					<p
						class="rounded-xl border border-warning-line bg-warning-subtle p-3 text-sm text-warning-text"
					>
						{m.compute_deploy_schema_newer()}
					</p>
				{/if}

				<section aria-labelledby="deployment-builds" class="grid gap-2">
					<h3 id="deployment-builds" class="text-sm font-semibold">{m.compute_deploy_builds()}</h3>
					<ul class="divide-y divide-line card">
						{#each current.builds as build (build.service_id)}
							<li class="grid gap-1 px-3.5 py-2.5 text-[13px]">
								<div class="flex items-center gap-2">
									<span class="font-mono font-medium">{build.service_name}</span>
									{#if build.builder}
										<span class="text-gray-11">{build.builder}</span>
									{/if}
									<StatusBadge view={buildView(build)} class="ml-auto" />
								</div>
								{#if build.image || build.duration_ms}
									<div class="flex flex-wrap items-center gap-x-3 text-gray-11">
										{#if build.image}
											<span class="font-mono text-[12px]">
												{build.image.split('@')[1]?.slice(0, 19) ?? build.image}
											</span>
										{/if}
										{#if build.image_bytes}<span>{bytes(build.image_bytes)}</span>{/if}
										{#if build.duration_ms}
											<span class="tabular-nums">{duration(build.duration_ms)}</span>
										{/if}
									</div>
								{/if}
								{#if build.strategy === 'recreate'}
									<p class="text-warning-text">{m.compute_deploy_recreate()}</p>
								{/if}
							</li>
						{/each}
					</ul>
				</section>

				{#if current.migrations && (current.migrations.database_id || current.migrations.pending.length > 0)}
					<section aria-labelledby="deployment-migrations" class="grid gap-2">
						<h3 id="deployment-migrations" class="flex items-center gap-2 text-sm font-semibold">
							{m.compute_deploy_migrations()}
							<span class="text-[13px] font-normal text-gray-11">
								{current.migrations.pending.length === 0
									? m.compute_deploy_migrations_none()
									: m.compute_deploy_migrations_pending({
											count: current.migrations.pending.length
										})}
							</span>
						</h3>
						{#if current.migrations.pending.length > 0}
							<ul class="divide-y divide-line card">
								{#each current.migrations.pending as file (file.name)}
									<li class="grid gap-1.5 px-3.5 py-2.5 text-[13px]">
										<div class="flex items-center gap-2">
											<span class="truncate font-mono">{file.name}</span>
											{#if file.destructive}
												<span
													class="ml-auto inline-flex items-center gap-1 rounded-full bg-danger-subtle px-2 py-px text-xs font-medium text-danger-text"
												>
													<TriangleAlertIcon class="size-3" aria-hidden="true" />
													{m.compute_deploy_destructive()}
												</span>
											{/if}
										</div>
										{#each file.findings as finding (finding.line)}
											<code class="rounded bg-gray-3 px-2 py-1 font-mono text-[12px] break-words">
												<span class="text-gray-11">{finding.line}:</span>
												{finding.statement}
											</code>
										{/each}
									</li>
								{/each}
							</ul>
						{/if}
					</section>
				{/if}

				{#if current.release_command}
					<section aria-labelledby="deployment-release" class="grid gap-2">
						<h3 id="deployment-release" class="text-sm font-semibold">
							{m.compute_deploy_release_command()}
						</h3>
						<code class="rounded-lg well px-3 py-2 font-mono text-[12.5px] break-words">
							{current.release_command.command}
						</code>
					</section>
				{/if}

				{#if developer}
					<section aria-labelledby="deployment-output" class="grid gap-2">
						<h3 id="deployment-output" class="text-sm font-semibold">
							{m.compute_deploy_output()}
						</h3>
						{#if logs.isPending}
							<div class="grid gap-2 card p-4" aria-busy="true">
								<Skeleton class="h-3.5 w-2/3" /><Skeleton class="h-3.5 w-1/2" />
							</div>
						{:else if logs.data && logs.data.data.length > 0}
							<div
								class="overflow-hidden card py-2"
								role="log"
								aria-live={moving ? 'polite' : 'off'}
							>
								<LogLines lines={logs.data.data} showService />
							</div>
						{:else}
							<p class="hollow px-4 py-5 text-center text-[13px] text-gray-11">
								{m.compute_logs_empty()}
							</p>
						{/if}
					</section>
				{/if}
			</div>

			{#if developer && (CANCELLABLE.has(current.status) || canRollback || canPromote || current.approval_id)}
				<Sheet.Footer class="flex-row flex-wrap justify-end gap-2 border-t px-5 py-3">
					{#if current.approval_id && current.status === 'awaiting_approval' && shell.workspace}
						<Button variant="outline" href={to.approvals(shell.workspace.slug)}>
							{m.compute_deploy_approval()}
						</Button>
					{/if}
					{#if CANCELLABLE.has(current.status)}
						<Button variant="outline" onclick={() => oncancel(current)}>
							{m.compute_deploy_cancel()}
						</Button>
					{/if}
					{#if canRollback}
						<Button variant="outline" onclick={() => onrollback(current)}>
							{m.compute_deploy_rollback()}
						</Button>
					{/if}
					{#if canPromote}
						<Button onclick={() => onpromote(current)}>{m.compute_deploy_promote()}</Button>
					{/if}
				</Sheet.Footer>
			{/if}
		{/if}
	</Sheet.Content>
</Sheet.Root>
