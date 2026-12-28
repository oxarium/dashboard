<script lang="ts">
	import { keys } from '#lib/api/keys.js';
	import { queryClient } from '#lib/api/query-client.js';
	import Card from '#lib/components/common/Card.svelte';
	import QueryError from '#lib/components/common/QueryError.svelte';
	import RowsSkeleton from '#lib/components/common/RowsSkeleton.svelte';
	import { toastFailure } from '#lib/components/common/failure-toast.js';
	import { scrollFocus } from '#lib/components/common/scroll-focus.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { RepositoryFile } from '#lib/features/apps/repository-file.svelte.js';
	import {
		canCancel,
		cancelDeployment,
		computeKeys,
		deploymentLogsQuery,
		deploymentQuery,
		IN_FLIGHT
	} from '#lib/features/compute/api.js';
	import { Choice } from '#lib/features/compute/choice.svelte.js';
	import ChooseApps from '#lib/features/compute/ChooseApps.svelte';
	import type { CreatedDeployment } from '#lib/features/compute/definitions-api.js';
	import DeployStages from '#lib/features/compute/DeployStages.svelte';
	import {
		deployKeys,
		linkRepository,
		type RepositoryLink
	} from '#lib/features/compute/deploys-api.js';
	import LogLines from '#lib/features/compute/LogLines.svelte';
	import { Missing } from '#lib/features/compute/missing.svelte.js';
	import MissingFields from '#lib/features/compute/MissingFields.svelte';
	import { isUnheard, OtherPort } from '#lib/features/compute/other-port.js';
	import { failureOf } from '#lib/features/compute/status.js';
	import { useShell } from '#lib/features/shell/context.svelte.js';
	import { duration } from '#lib/i18n/format.js';
	import { patient } from '#lib/patient.js';
	import { m } from '#lib/paraglide/messages.js';
	import type { ResolvedPathname } from '$app/types';
	import { createInfiniteQuery, createQuery } from '@tanstack/svelte-query';
	import { keyProblem, readAddress } from './address';
	import { deployRepository, reopened } from './api';
	import DeployKey from './DeployKey.svelte';
	import { followEnd } from './follow-end';

	/**
	 * The first deployment of a project while it is built, with its output as it comes, or why it
	 * failed and what to do about it. Once it serves, the page shows the app instead.
	 */
	let {
		projectId,
		environmentId,
		branch,
		deployment,
		link,
		settings,
		variables,
		onstarted
	}: {
		projectId: string;
		environmentId: string;
		/** The one that a preview follows. */
		branch?: string | null | undefined;
		deployment: { id: string; number: number };
		/** The project's repository, which another try is built from. */
		link: RepositoryLink | null;
		settings: ResolvedPathname;
		variables: ResolvedPathname;
		onstarted: (deployment: CreatedDeployment) => void;
	} = $props();

	const shell = useShell();
	const developer = $derived(shell.can('developer'));
	const detail = createQuery(() => deploymentQuery(deployment.id));
	const current = $derived(detail.data);
	const moving = $derived(current !== undefined && IN_FLIGHT.has(current.status));
	const failed = $derived(current?.status === 'failed');
	const logs = createInfiniteQuery(() => ({
		...deploymentLogsQuery(
			current ?? { id: deployment.id, status: 'queued' as const, finished_at: null }
		),
		enabled: developer && current !== undefined
	}));
	const lines = $derived((logs.data?.pages.flatMap((page) => page.data) ?? []).reverse());
	const several = $derived(
		new Set(lines.flatMap(({ service_name }) => service_name ?? [])).size > 1
	);

	let clock = $state(Date.now());
	$effect(() => {
		if (!moving) return;
		const timer = setInterval(() => (clock = Date.now()), 1000);
		return () => clearInterval(timer);
	});
	const took = $derived.by(() => {
		if (!current?.started_at) return undefined;
		const until = current.finished_at ? Date.parse(current.finished_at) : clock;
		return duration(until - Date.parse(current.started_at));
	});

	// It serves, or it ended otherwise: the rest of the page is about something else then.
	$effect(() => {
		if (!current || moving) return;
		void queryClient.invalidateQueries({ queryKey: keys.projectSummaries(projectId) });
		void queryClient.invalidateQueries({ queryKey: computeKeys.all(environmentId) });
		// The first build says which branch it took, and which key the Git server showed.
		void queryClient.invalidateQueries({ queryKey: deployKeys.repository(projectId) });
	});
	// What a compose file lists is an app as soon as it is built: then its own card says how it starts.
	const listed = $derived(
		Boolean(current?.source.compose_file) && ['releasing', 'ready'].includes(current?.status ?? '')
	);
	$effect(() => {
		if (listed) void queryClient.invalidateQueries({ queryKey: keys.project(projectId) });
	});

	let busy = $state(false);
	async function act(action: () => Promise<unknown>) {
		busy = true;
		try {
			await action();
		} catch (error) {
			toastFailure(error);
		} finally {
			busy = false;
		}
	}
	const mine = () => (developer && link ? current : undefined);
	const missing = new Missing(mine);
	const other = new OtherPort(mine);
	const choice = new Choice(mine);
	const file = new RepositoryFile(
		() => shell.workspace?.id ?? '',
		() => choice.file
	);
	const loadQuestions = patient(() => import('#lib/features/apps/FileQuestions.svelte'));
	const again = () =>
		act(async () => {
			await missing.save();
			await other.use();
			await file.send(async (chosen) => {
				const what = chosen ? { file: chosen } : { apps: choice.picked };
				onstarted(await deployRepository(projectId, environmentId, branch, what));
			});
		});
	const cancel = () =>
		act(async () => {
			await cancelDeployment(deployment.id);
			await detail.refetch();
		});

	/** An address that nobody may read without a key: the same one gets one. */
	const unread = $derived(current?.status_message === 'source_fetch_failed');
	const locked = $derived.by(() => {
		if (!unread || link?.git?.auth !== 'none') return null;
		const address = readAddress(link.git.url);
		// The port of its SSH is something only its owner knows: the settings have the field for it.
		return typeof address === 'string' || keyProblem(address) ? null : link;
	});
	const withKey = () =>
		act(async () => {
			if (!locked?.git) return;
			const opened = await linkRepository(
				projectId,
				reopened({ ...locked, git: locked.git }, 'key')
			);
			queryClient.setQueryData(deployKeys.repository(projectId), opened);
		});
	/** Whether the reason lies in how the project is set up, or in what it is given. */
	const place = $derived.by(() => {
		if (other.port !== null || current?.source.compose_file) return null;
		if (unread) return link?.git && link.git.auth !== 'key' && !locked ? 'settings' : null;
		const code = current?.status_message ?? '';
		if (
			['detection_failed', 'start_command_required', 'config_invalid'].includes(code) ||
			isUnheard(current)
		)
			return 'settings';
		return ['build_failed', 'release_command_failed', 'unhealthy'].includes(code)
			? 'variables'
			: null;
	});
</script>

{#snippet questions()}
	{#if file.open}
		{#await loadQuestions() then { default: FileQuestions }}
			<FileQuestions
				{file}
				fresh
				onsubmit={() => void again()}
				class="border-t border-line px-5 py-4"
			/>
		{/await}
	{/if}
{/snippet}

<Card title={m.compute_deploy_numbered({ number: deployment.number })} count={took} flush>
	{#snippet actions()}
		{#if current && developer}
			<div class="flex flex-wrap items-center gap-2">
				{#if choice.open}
					<Button size="sm" disabled={busy || !choice.made || file.loading} onclick={again}>
						{file.blocked ? m.action_retry() : m.compute_new_submit()}
					</Button>
				{:else if failed}
					{#if locked && shell.can('admin')}
						<Button size="sm" variant="outline" disabled={busy} onclick={withKey}>
							{m.git_use_key()}
						</Button>
					{:else if place === 'settings'}
						<Button size="sm" variant="outline" href={settings}>
							{m.compute_new_settings_link()}
						</Button>
					{:else if place === 'variables'}
						<Button size="sm" variant="outline" href={variables}>{m.nav_variables()}</Button>
					{/if}
					{#if link}
						<Button size="sm" disabled={busy} onclick={again}>
							{#if other.port !== null}
								{m.compute_use_port({ port: other.port })}
							{:else}
								{missing.answered || file.answered ? m.missing_save_retry() : m.action_retry()}
							{/if}
						</Button>
					{/if}
				{:else if canCancel(current)}
					<Button size="sm" variant="outline" disabled={busy} onclick={cancel}>
						{m.action_cancel()}
					</Button>
				{/if}
			</div>
		{/if}
	{/snippet}
	{#if detail.isError}
		<div class="px-5 py-4"><QueryError error={detail.error} retry={() => detail.refetch()} /></div>
	{:else if !current}
		<div class="px-5"><RowsSkeleton rows={2} columns={1} /></div>
	{:else}
		{#if choice.open}
			<ChooseApps {choice} class="px-5 pt-4 pb-1.5" />
			{@render questions()}
		{:else if failed}
			<div class="grid gap-2 px-5 py-4 text-sm" role="alert">
				<p class="font-medium text-danger-text">
					{failureOf(current, shell.cloud) ?? m.compute_deploy_status_failed()}
				</p>
				{#if current.status_detail}
					<pre
						class="overflow-x-auto rounded-md well p-2.5 font-mono text-[12.5px] leading-5 whitespace-pre-wrap">{current.status_detail}</pre>
				{/if}
			</div>
			{#if file.open}
				{@render questions()}
			{:else}
				<MissingFields {missing} class="border-t border-line px-5 py-4" />
			{/if}
			{#if unread && link?.git?.auth === 'key'}
				<div class="border-t border-line px-5 py-4"><DeployKey git={link.git} /></div>
			{/if}
		{:else}
			<div class="px-5 py-4">
				<DeployStages status={current.status} source={current.source} labels />
			</div>
		{/if}
		{#if lines.length > 0 && !choice.open}
			<div
				class="max-h-96 overflow-y-auto border-t border-line py-2 outline-none [--log-edge:1.25rem] focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
				data-testid="first-build-log"
				use:followEnd
				use:scrollFocus={m.compute_deploy_output()}
			>
				<LogLines {lines} showService={several} />
			</div>
		{/if}
	{/if}
</Card>
