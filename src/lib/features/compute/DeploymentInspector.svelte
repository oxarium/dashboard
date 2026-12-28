<script lang="ts">
	import ActorLabel from '#lib/components/common/ActorLabel.svelte';
	import ConfirmDialog from '#lib/components/common/ConfirmDialog.svelte';
	import CopyButton from '#lib/components/common/CopyButton.svelte';
	import Inspector from '#lib/components/common/Inspector.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Skeleton } from '#lib/components/ui/skeleton/index.js';
	import { toastFailure } from '#lib/components/common/failure-toast.js';
	import StatusBadge from '#lib/features/fleet/StatusBadge.svelte';
	import { bytes } from '#lib/features/fleet/units.js';
	import { RepositoryFile } from '#lib/features/apps/repository-file.svelte.js';
	import { useShell } from '#lib/features/shell/context.svelte.js';
	import { dateTime, duration } from '#lib/i18n/format.js';
	import { patient } from '#lib/patient.js';
	import { m } from '#lib/paraglide/messages.js';
	import { to } from '#lib/routes.js';
	import { createInfiniteQuery, createQuery } from '@tanstack/svelte-query';
	import { tick } from 'svelte';
	import {
		canCancel,
		deploymentLogsQuery,
		deploymentQuery,
		IN_FLIGHT,
		type Deployment
	} from './api';
	import DeployStages from './DeployStages.svelte';
	import FileBesideCode from './FileBesideCode.svelte';
	import LogLines from './LogLines.svelte';
	import { createDeployment, type ChosenFile } from './definitions-api';
	import { leftBehind, madeDisks } from './disks';
	import MigrationPlanView from './MigrationPlanView.svelte';
	import { Choice } from './choice.svelte.js';
	import ChooseApps from './ChooseApps.svelte';
	import { Missing } from './missing.svelte.js';
	import { OtherPort } from './other-port.js';
	import MissingFields from './MissingFields.svelte';
	import { buildView, failureOf, deploymentStatusView, imagesText, shortSha } from './status';

	/**
	 * One deployment beside the list: how far it got, what it built, what it will do to the
	 * database, its output.
	 */
	let {
		deployment,
		title,
		live,
		serving,
		newest,
		canRollback,
		canPromote,
		onrollback,
		onpromote,
		oncancel,
		onstarted,
		onclose
	}: {
		/** From the list; refreshed here while it is open. */
		deployment: Deployment;
		title: string;
		live: boolean;
		/** Something runs: while this one failed, that goes on. */
		serving: boolean;
		/** None came after it: when it failed, this is the place to try again. */
		newest: boolean;
		canRollback: boolean;
		canPromote: boolean;
		onrollback: (deployment: Deployment) => void;
		onpromote: (deployment: Deployment) => void;
		oncancel: (deployment: Deployment) => void;
		/** Another try, with what was missing. */
		onstarted: (deployment: { id: string }) => void;
		onclose: () => void;
	} = $props();

	const shell = useShell();
	const developer = $derived(shell.can('developer'));
	const detail = createQuery(() => deploymentQuery(deployment.id));
	const current = $derived(
		detail.data && detail.data.id === deployment.id ? detail.data : deployment
	);
	const moving = $derived(IN_FLIGHT.has(current.status));
	// Logs can contain what the app prints: developers and up (compute.md, permissions).
	const logs = createInfiniteQuery(() => ({
		...deploymentLogsQuery(current),
		enabled: developer
	}));
	const lines = $derived((logs.data?.pages.flatMap((page) => page.data) ?? []).reverse());
	let output = $state<HTMLElement>();
	/** Earlier lines come in above: the one that was on top stays in view. */
	async function loadOlder() {
		const top = output?.querySelector('li');
		await logs.fetchNextPage();
		await tick();
		top?.scrollIntoView({ block: 'center' });
	}
	const took = $derived(
		current.finished_at && current.started_at
			? Date.parse(current.finished_at) - Date.parse(current.started_at)
			: null
	);
	const staged = $derived(moving || current.status === 'awaiting_approval');
	const failure = $derived(failureOf(current, shell.cloud));
	const mine = () => (developer && newest && current.source.type === 'git' ? current : undefined);
	const missing = new Missing(mine);
	const other = new OtherPort(mine);
	const choice = new Choice(mine);
	const file = new RepositoryFile(
		() => shell.workspace?.id ?? '',
		() => choice.file
	);
	const loadQuestions = patient(() => import('#lib/features/apps/FileQuestions.svelte'));
	/** The same branch once more. */
	const anew = (more?: Parameters<typeof createDeployment>[2], chosen?: ChosenFile) => {
		const { git, environment_id } = current;
		const branch = git?.branch ? { branch: git.branch } : {};
		return createDeployment(environment_id, { type: 'git', ...branch, ...chosen }, more);
	};
	let retrying = $state(false);
	async function again() {
		retrying = true;
		try {
			await missing.save();
			await other.use();
			await file.send(async (chosen) => {
				onstarted(await anew(choice.open && !chosen ? { apps: choice.picked } : {}, chosen));
			});
		} catch (error) {
			toastFailure(error);
		} finally {
			retrying = false;
		}
	}
	// The disks went with a lost server and did not come back: it can begin without what was on them.
	let emptying = $state(false);
	const canEmpty = $derived(
		newest && current.source.type === 'git' && current.status_message === 'restore_failed'
	);
	const acts = $derived(
		developer &&
			(canCancel(current) ||
				canRollback ||
				canPromote ||
				canEmpty ||
				missing.answered ||
				file.answered ||
				other.port !== null ||
				choice.open ||
				Boolean(current.approval_id))
	);
	/** Variables that it made by itself: keys that nobody has to think up, the database's address. */
	const made = $derived(current.needs?.made ?? []);
	const disks = $derived(madeDisks(current));
	/** Names under which the code reads where it is found itself. They are nobody's variables. */
	const address = $derived(current.needs?.address ?? []);
	const TERM = 'text-[13px] text-gray-11';
</script>

{#snippet questions()}
	{#if file.open}
		{#await loadQuestions() then { default: FileQuestions }}
			<FileQuestions {file} fresh={!serving} onsubmit={() => void again()} />
		{/await}
	{/if}
{/snippet}

{#snippet content()}
	<div class="grid content-start gap-6">
		<dl class="grid grid-cols-[6.5rem_minmax(0,1fr)] items-baseline gap-x-4 gap-y-2.5 text-sm">
			<dt class={TERM}>{m.inspector_what()}</dt>
			<dd class="wrap-anywhere">{title}</dd>
			<dt class={TERM}>{m.field_status()}</dt>
			<dd class="flex flex-wrap items-center gap-x-3">
				{#if live}
					<span class="inline-flex items-center gap-2">
						<span class="dot text-moss" aria-hidden="true"></span>{m.compute_deploy_live()}
					</span>
				{:else}
					<StatusBadge view={deploymentStatusView(current.status)} class="text-sm" />
				{/if}
				{#if current.awaited_images}
					<span class="text-gray-11 tabular-nums">{imagesText(current.awaited_images)}</span>
				{/if}
			</dd>
			{#if current.git?.sha}
				<dt class={TERM}>{m.compute_deploy_commit()}</dt>
				<dd class="flex min-w-0 items-center gap-1">
					<code class="font-mono text-[13px]">{shortSha(current.git.sha)}</code>
					<CopyButton value={current.git.sha} variant="ghost" size="icon-sm" />
				</dd>
			{/if}
			{#if current.git?.branch}
				<dt class={TERM}>{m.compute_deploy_branch()}</dt>
				<dd class="min-w-0 truncate font-mono text-[13px]">{current.git.branch}</dd>
			{/if}
			{#if made.length > 0 || disks.length > 0 || current.needs?.database === 'made'}
				<dt class={TERM}>{m.compute_deploy_made()}</dt>
				<dd class="flex flex-wrap gap-x-2.5 gap-y-0.5" data-testid="deployment-made">
					{#if current.needs?.database === 'made'}<span>{m.nav_database()}</span>{/if}
					{#each disks as path (path)}<span>{m.compute_deploy_made_disk({ path })}</span>{/each}
					{#each made as key (key)}<code class="font-mono text-[13px]">{key}</code>{/each}
				</dd>
			{/if}
			{#if address.length > 0}
				<dt class={TERM}>{m.compute_deploy_address()}</dt>
				<dd class="flex flex-wrap gap-x-2.5 gap-y-0.5" data-testid="deployment-address">
					{#each address as key (key)}<code class="font-mono text-[13px]">{key}</code>{/each}
				</dd>
			{/if}
			<dt class={TERM}>{m.inspector_by()}</dt>
			<dd><ActorLabel actor={current.created_by} /></dd>
			<dt class={TERM}>{m.inspector_when()}</dt>
			<dd>
				{dateTime(current.created_at)}{#if took !== null}<span class="text-gray-11">
						, {duration(took)}
					</span>{/if}
			</dd>
		</dl>

		{#if staged}
			<DeployStages status={current.status} source={current.source} labels />
		{/if}

		{#if choice.open}
			<ChooseApps {choice} />
			{@render questions()}
		{:else if current.status === 'failed'}
			<div class="grid gap-2 text-sm" role="alert">
				<p class="font-medium text-danger-text">
					{failure ?? m.compute_deploy_status_failed()}
				</p>
				{#if current.status_detail}
					<pre
						class="overflow-x-auto rounded-md well p-2.5 font-mono text-[12.5px] leading-5 whitespace-pre-wrap">{current.status_detail}</pre>
				{/if}
				{#if serving}
					<p class="text-[13px] text-gray-11">{m.compute_deploy_still_serving()}</p>
				{/if}
			</div>
			{#if file.open}{@render questions()}{:else}<MissingFields {missing} />{/if}
		{/if}

		{#if live}
			{#each leftBehind(current) as file (file.service_name)}
				<FileBesideCode {file} deployment={current} may={developer && newest} {onstarted} />
			{/each}
		{/if}

		{#if current.schema_newer}
			<p class="relative text-sm">
				<span class="hang dot text-amber" aria-hidden="true"></span>
				{m.compute_deploy_schema_newer()}
			</p>
		{/if}

		<section aria-labelledby="deployment-builds" class="grid gap-2">
			<h3 id="deployment-builds" class="text-sm font-medium">{m.compute_deploy_builds()}</h3>
			<ul class="rows">
				{#each current.builds as build (build.service_id)}
					<li class="row flex-wrap gap-x-3 gap-y-0.5 py-2 text-[13px]">
						<span class="font-mono font-medium">{build.service_name}</span>
						{#if build.framework || build.builder}
							<span class="text-gray-11">{build.framework ?? build.builder}</span>
						{/if}
						<StatusBadge view={buildView(build)} class="ml-auto" />
						{#if build.image || build.duration_ms}
							<div class="flex w-full flex-wrap items-center gap-x-3 text-gray-11">
								{#if build.image}
									<span class="font-mono text-[12px]">
										{build.image.split('@')[1]?.slice(0, 19) ?? build.image}
									</span>
								{/if}
								{#if build.image_bytes}<span>{bytes(build.image_bytes)}</span>{/if}
								{#if build.duration_ms}
									<span>{duration(build.duration_ms)}</span>
								{/if}
							</div>
						{/if}
						{#if build.strategy === 'recreate'}
							<p class="w-full">{m.compute_deploy_recreate()}</p>
						{/if}
					</li>
				{/each}
			</ul>
		</section>

		{#if current.migrations && (current.migrations.database_id || current.migrations.pending.length > 0)}
			<MigrationPlanView plan={current.migrations} />
		{/if}

		{#if current.release_command}
			<section aria-labelledby="deployment-release" class="grid gap-2">
				<h3 id="deployment-release" class="text-sm font-medium">
					{m.compute_deploy_release_command()}
				</h3>
				<code class="font-mono text-[12.5px] break-words">
					{current.release_command.command}
				</code>
			</section>
		{/if}

		{#if developer}
			<section aria-labelledby="deployment-output" class="grid gap-2">
				<h3 id="deployment-output" class="text-sm font-medium">
					{m.compute_deploy_output()}
				</h3>
				{#if logs.isPending}
					<div class="grid gap-2" aria-busy="true">
						<Skeleton class="h-3.5 w-2/3" /><Skeleton class="h-3.5 w-1/2" />
					</div>
				{:else if lines.length > 0}
					<div class="-mx-5 border-y border-line py-2 [--log-edge:1.25rem]">
						{#if logs.hasNextPage}
							<Button
								variant="ghost"
								size="sm"
								class="mx-2.5 mb-1"
								disabled={logs.isFetchingNextPage}
								onclick={loadOlder}
							>
								{logs.isFetchingNextPage ? m.state_loading() : m.compute_logs_older()}
							</Button>
						{/if}
						<div bind:this={output} role="log" aria-live={moving ? 'polite' : 'off'}>
							<LogLines {lines} showService />
						</div>
					</div>
				{:else}
					<p class="text-[13px] text-gray-11">{m.compute_logs_empty()}</p>
				{/if}
			</section>
		{/if}
	</div>
{/snippet}

{#snippet actions()}
	{#if choice.open}
		<Button disabled={retrying || !choice.made || file.loading} onclick={again}>
			{file.blocked ? m.action_retry() : m.compute_new_submit()}
		</Button>
	{:else if other.port !== null}
		<Button disabled={retrying} onclick={again}>{m.compute_use_port({ port: other.port })}</Button>
	{:else if missing.answered || file.answered}
		<Button disabled={retrying} onclick={again}>{m.missing_save_retry()}</Button>
	{/if}
	{#if canEmpty}
		<Button variant="outline" onclick={() => (emptying = true)}>{m.app_lost_empty()}</Button>
	{/if}
	{#if canPromote}
		<Button onclick={() => onpromote(current)}>{m.compute_deploy_promote()}</Button>
	{/if}
	{#if canRollback}
		<Button variant="outline" onclick={() => onrollback(current)}>
			{m.compute_deploy_rollback()}
		</Button>
	{/if}
	{#if canCancel(current)}
		<Button variant="outline" onclick={() => oncancel(current)}>
			{m.compute_deploy_cancel()}
		</Button>
	{/if}
	{#if current.approval_id && current.status === 'awaiting_approval' && shell.workspace}
		<Button variant="outline" href={to.approvals(shell.workspace.slug)}>
			{m.compute_deploy_approval()}
		</Button>
	{/if}
{/snippet}

<Inspector
	title={m.compute_deploy_numbered({ number: current.number })}
	{onclose}
	footer={acts ? actions : undefined}
>
	{@render content()}
</Inspector>

<ConfirmDialog
	bind:open={emptying}
	title={m.app_lost_empty_title({ name: shell.project?.name ?? '' })}
	description={m.disks_empty_text()}
	confirmLabel={m.app_lost_empty()}
	onConfirm={async () => onstarted(await anew({ empty_disks: true }))}
/>
