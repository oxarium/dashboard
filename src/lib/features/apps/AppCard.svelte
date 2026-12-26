<script lang="ts">
	import { queryClient } from '#lib/api/query-client.js';
	import type { Project } from '#lib/api/types.js';
	import Card from '#lib/components/common/Card.svelte';
	import ConfirmDialog from '#lib/components/common/ConfirmDialog.svelte';
	import CopyButton from '#lib/components/common/CopyButton.svelte';
	import QueryError from '#lib/components/common/QueryError.svelte';
	import RelativeTime from '#lib/components/common/RelativeTime.svelte';
	import RowsSkeleton from '#lib/components/common/RowsSkeleton.svelte';
	import TypeToConfirm from '#lib/components/common/TypeToConfirm.svelte';
	import { toastFailure } from '#lib/components/common/failure-toast.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import {
		canCancel,
		cancelDeployment,
		computeKeys,
		deploymentQuery,
		IN_FLIGHT,
		servicesQuery,
		type DeploymentStatus
	} from '#lib/features/compute/api.js';
	import {
		deploymentFailure,
		imagesText,
		serviceStatusView
	} from '#lib/features/compute/status.js';
	import StatusBadge from '#lib/features/fleet/StatusBadge.svelte';
	import { bytes } from '#lib/features/fleet/units.js';
	import { useShell } from '#lib/features/shell/context.svelte.js';
	import { formatNumber } from '#lib/i18n/format.js';
	import { getLocale } from '#lib/i18n/locale.js';
	import { m } from '#lib/paraglide/messages.js';
	import { to, withQuery } from '#lib/routes.js';
	import type { ResolvedPathname } from '$app/types';
	import EyeIcon from '@lucide/svelte/icons/eye';
	import EyeOffIcon from '@lucide/svelte/icons/eye-off';
	import { createQuery } from '@tanstack/svelte-query';
	import { toast } from 'svelte-sonner';
	import Findings from './Findings.svelte';
	import LostDisks from './LostDisks.svelte';
	import RestoreRow from './RestoreRow.svelte';
	import { deleteAppVolume, projectAppQuery, refreshApp, updateApp, type ProjectApp } from './api';
	import {
		appBackupsQuery,
		backupTrouble,
		disksLost,
		lastGood,
		problemText,
		restoreUnderWay,
		underWay,
		wayText
	} from './backups';
	import { textsIn } from './model';
	import { databaseText } from './words';

	/**
	 * What a project that is an app has beyond any other: while it is installed its services as
	 * they come up, one after the other; afterwards how to sign in to it, whose Postgres it uses,
	 * its disks and when they were last backed up, and the newer version when there is one.
	 */
	let {
		project,
		environmentId,
		live,
		latest,
		deployments
	}: {
		project: Project;
		environmentId: string;
		/** Something serves already: what is shown is the app, not its install. */
		live: boolean;
		/** The newest deployment, while it is not the one that serves. */
		latest: {
			id: string;
			status: DeploymentStatus;
			/** `Deployment.status_message`, as the project's summary passes it on. */
			status_message: string | null;
		} | null;
		/** The Deployments tab: the output of a failed install is there. */
		deployments: ResolvedPathname;
	} = $props();

	type Failure = Parameters<typeof deploymentFailure>[0];
	const shell = useShell();
	const ws = $derived(shell.workspace!);
	const name = $derived(project.app?.name ?? project.name);
	const developer = $derived(shell.can('developer'));
	const admin = $derived(shell.can('admin'));
	const query = createQuery(() => projectAppQuery(project.id));
	const app = $derived(query.data);
	const services = createQuery(() => ({
		...servicesQuery(environmentId),
		// Until everything answers the list moves by itself.
		refetchInterval: !live && latest && IN_FLIGHT.has(latest.status) ? 1_500 : false
	}));
	const running = $derived((services.data ?? []).filter((one) => one.status === 'running').length);
	const failed = $derived(!live && latest?.status === 'failed');

	// While a newer version comes the app says so itself, and until its images are there it can be
	// called off: nothing was stopped yet. The project's summary may still be a few seconds old.
	let started = $state<string | null>(null);
	const newest = $derived(
		!live ? null : latest && IN_FLIGHT.has(latest.status) ? latest.id : started
	);
	const next = createQuery(() => ({
		...deploymentQuery(newest ?? ''),
		enabled: newest !== null
	}));
	const coming = $derived(
		newest !== null && next.data && !IN_FLIGHT.has(next.data.status) ? null : newest
	);
	const awaited = $derived(coming ? (next.data?.awaited_images ?? null) : null);

	const stored = createQuery(() => ({ ...appBackupsQuery(project.id), enabled: live }));
	const backups = $derived(live ? (stored.data ?? null) : null);
	const list = $derived(to.projectBackups(ws.slug, project.id));
	const restoring = $derived(backups ? restoreUnderWay(backups) : null);
	const lost = $derived(live && !restoring && !coming && disksLost(services.data));
	// A restore is a deployment too, and says so itself.
	const newer = $derived(
		coming !== null && !stored.isPending && coming !== backups?.restore?.deployment_id
	);
	// Before anything of an update is touched the disks are backed up.
	const saving = $derived(
		newer ? backups?.data.find((one) => one.why === 'update' && underWay(one)) : undefined
	);
	const unsaved = $derived(
		live &&
			!coming &&
			!lost &&
			latest?.status === 'failed' &&
			latest.status_message === 'backup_failed'
	);
	const lastTry = $derived(backups?.data.find((one) => one.why === 'update' && !underWay(one)));
	const good = $derived(backups ? lastGood(backups) : undefined);
	const trouble = $derived(backups && !unsaved ? backupTrouble(backups) : null);

	const refresh = () => refreshApp(project.id, environmentId);
	// An install, an update or a restore is over: the disks, the addresses and the services are
	// asked for once more.
	let moving: boolean | undefined;
	$effect(() => {
		const now = !live || coming !== null || restoring !== null;
		if (moving && !now) void refresh();
		moving = now;
	});

	let shown = $state(false);
	let updating = $state(false);
	let unprotected = $state(false);
	let retrying = $state(false);
	let dropping = $state<ProjectApp['volumes'][number] | null>(null);
	let dropOpen = $state(false);

	async function update(change: { without_backup?: true } = {}) {
		started = await updateApp(project.id, change);
		await refresh();
	}
	/** The same install once more, with the variables as they are now. */
	async function retry() {
		retrying = true;
		try {
			await update();
		} catch (error) {
			toastFailure(error);
		} finally {
			retrying = false;
		}
	}
	let canceling = $state(false);
	async function cancel() {
		if (!coming) return;
		canceling = true;
		try {
			const { id } = await cancelDeployment(coming);
			toast.success(m.apps_update_canceled());
			await queryClient.invalidateQueries({ queryKey: computeKeys.deployment(id) });
		} catch (error) {
			toastFailure(error);
		} finally {
			canceling = false;
		}
		await refresh();
	}
	async function drop(typed: string) {
		if (!dropping) return;
		await deleteAppVolume(project.id, dropping.id, typed);
		toast.success(m.apps_disk_deleted());
		await query.refetch();
	}

	const TERM = 'text-[13px] leading-5 text-gray-11';
	const FACTS = 'grid grid-cols-[7.5rem_minmax(0,1fr)] items-center gap-x-4 gap-y-2.5 text-sm';
</script>

{#snippet copyable(value: string, hidden: boolean)}
	<dd class="flex min-w-0 items-center gap-1">
		<code
			class="min-w-0 truncate font-mono text-[13px]"
			data-testid={hidden ? 'app-password' : 'app-user'}
		>
			{hidden && !shown ? '••••••••••••' : value}
		</code>
		{#if hidden}
			<Button
				variant="ghost"
				size="icon-sm"
				aria-label={shown ? m.password_hide() : m.password_show()}
				aria-pressed={shown}
				onclick={() => (shown = !shown)}
			>
				{#if shown}<EyeOffIcon aria-hidden="true" />{:else}<EyeIcon aria-hidden="true" />{/if}
			</Button>
		{/if}
		<CopyButton {value} variant="ghost" size="icon-sm" />
	</dd>
{/snippet}

{#if !live}
	<Card
		title={failed ? m.apps_install_failed() : m.apps_installing()}
		count={services.data && services.data.length > 0 && !failed
			? `${formatNumber(running)}/${formatNumber(services.data.length)}`
			: undefined}
		flush
	>
		{#snippet actions()}
			<div class="flex items-center gap-2">
				{#if latest}
					<Button size="sm" variant="outline" href={withQuery(deployments, { open: latest.id })}>
						{m.today_logs()}
					</Button>
				{/if}
				{#if failed && developer}
					<Button size="sm" disabled={retrying} onclick={retry}>{m.action_retry()}</Button>
				{/if}
			</div>
		{/snippet}
		{#if failed && latest}
			<p class="border-b border-line px-5 py-3 text-sm text-danger-text" role="alert">
				{deploymentFailure(latest.status_message as Failure, shell.cloud) ?? m.error_unknown()}
			</p>
		{/if}
		{#if services.isError}
			<div class="px-5 py-4">
				<QueryError error={services.error} retry={() => services.refetch()} />
			</div>
		{:else if !services.data}
			<div class="px-5"><RowsSkeleton rows={2} /></div>
		{:else}
			<ul class="rows" data-testid="app-installing" aria-live="polite">
				{#each services.data as service (service.service_id)}
					<li class="row min-h-11 text-sm">
						<span class="min-w-0 flex-1 truncate font-mono font-medium">
							{service.service_name}
						</span>
						<StatusBadge
							pill
							view={service.status === 'not_deployed' && !failed
								? { label: m.compute_deploy_build_pending(), tone: 'neutral' }
								: serviceStatusView(service.status)}
						/>
					</li>
				{/each}
			</ul>
		{/if}
	</Card>
{/if}

{#if live || app?.login}
	<Card title={name} flush>
		{#snippet actions()}
			{#if live && developer && app && !coming && !lost && !restoring}
				{#if app.update}
					<Button size="sm" variant="outline" onclick={() => (updating = true)}>
						{m.apps_update()}
					</Button>
				{:else if app.slug === null}
					<Button
						size="sm"
						variant="outline"
						href={withQuery(to.appsCompose(ws.slug), { project: project.id })}
					>
						{m.apps_change_file()}
					</Button>
				{/if}
			{/if}
		{/snippet}
		{#if query.isError}
			<div class="px-5 py-4"><QueryError error={query.error} retry={() => query.refetch()} /></div>
		{:else if !app}
			<div class="px-5"><RowsSkeleton rows={3} columns={1} /></div>
		{:else}
			<div class="divide-y divide-line" data-testid="app-card">
				{#if newer}
					<div
						class="flex min-h-12 flex-wrap items-center gap-x-3 gap-y-1 px-5 py-2.5 text-sm"
						data-testid="app-updating"
						aria-live="polite"
					>
						<StatusBadge view={{ label: m.apps_updating(), tone: 'progress' }} />
						{#if awaited}
							<span class="text-gray-11 tabular-nums">{imagesText(awaited)}</span>
						{:else if saving}
							<span class="text-gray-11 tabular-nums">
								{m.app_backup_first()} · {wayText(saving)}
							</span>
						{/if}
						{#if developer && next.data && canCancel(next.data)}
							<Button
								size="sm"
								variant="outline"
								class="ml-auto"
								disabled={canceling}
								onclick={cancel}
							>
								{m.apps_update_cancel()}
							</Button>
						{/if}
					</div>
				{/if}
				{#if lost}
					<LostDisks
						projectId={project.id}
						{name}
						backups={good && admin ? list : undefined}
						may={developer}
						onstarted={(id) => {
							started = id;
							return refresh();
						}}
					/>
				{/if}
				{#if backups}
					<RestoreRow
						projectId={project.id}
						{name}
						{backups}
						{lost}
						may={admin}
						onchange={refresh}
					/>
				{/if}
				{#if unsaved}
					<div
						class="flex min-h-12 flex-wrap items-center gap-x-3 gap-y-2 px-5 py-2.5 text-sm"
						data-testid="app-update-unsaved"
					>
						<p class="min-w-0 flex-1 basis-56">
							<span class="font-medium text-danger-text">{m.app_update_no_backup()}</span>
							{#if lastTry?.state === 'failed'}
								<span class="text-gray-11" data-tooltip={lastTry.problem_detail ?? undefined}>
									{problemText(lastTry)}
								</span>
							{/if}
						</p>
						{#if developer && app.slug === null}
							<Button
								size="sm"
								variant="outline"
								href={withQuery(to.appsCompose(ws.slug), {
									project: project.id,
									without_backup: '1'
								})}
							>
								{m.app_update_without()}
							</Button>
						{:else if developer}
							<Button size="sm" variant="outline" onclick={() => (unprotected = true)}>
								{m.app_update_without()}
							</Button>
						{/if}
					</div>
				{/if}
				{#if app.login}
					<div class="px-5 py-4">
						<dl class={FACTS} aria-label={m.apps_login()}>
							{#if app.login.user}
								<dt class={TERM}>{m.apps_login_user()}</dt>
								{@render copyable(app.login.user, false)}
							{/if}
							{#if app.login.password}
								<dt class={TERM}>{m.apps_login_password()}</dt>
								{@render copyable(app.login.password, true)}
							{/if}
						</dl>
						{#if app.login.note}
							<p class={['text-sm text-gray-11', (app.login.user || app.login.password) && 'mt-3']}>
								{textsIn(app.translations, getLocale()).note ?? app.login.note}
							</p>
						{/if}
					</div>
				{/if}
				{#if live && (app.databases.length > 0 || app.volumes.length > 0)}
					<dl class={[FACTS, 'px-5 py-4']}>
						{#each app.databases as database (database.service)}
							<dt class={TERM}>{m.apps_database()}</dt>
							<dd>
								{#if database.shared}
									<Button variant="link" href={to.appsDatabase(ws.slug)}>
										{databaseText(database)}
									</Button>
								{:else}
									{databaseText(database)}
								{/if}
								{#if database.bytes_used != null}
									<span class="text-gray-11 tabular-nums">{bytes(database.bytes_used)}</span>
								{/if}
							</dd>
						{/each}
						{#each app.volumes as volume, i (volume.id)}
							<dt class={TERM}>{i === 0 ? m.apps_disks() : ''}</dt>
							<dd class="flex min-w-0 flex-wrap items-center gap-x-2">
								<span class="truncate">{volume.name}</span>
								{#if volume.bytes_used != null}
									<span class="text-gray-11 tabular-nums">{bytes(volume.bytes_used)}</span>
								{/if}
								{#if !volume.in_use}
									<span class="text-warning-text">{m.apps_disk_unused()}</span>
									{#if admin}
										<Button
											size="sm"
											variant="ghost"
											onclick={() => {
												dropping = volume;
												dropOpen = true;
											}}
										>
											{m.action_delete()}
										</Button>
									{/if}
								{/if}
							</dd>
						{/each}
						{#if backups && app.volumes.length > 0}
							<dt class={TERM}>{m.nav_backups()}</dt>
							<dd class="flex min-w-0 flex-wrap items-center gap-x-2" data-testid="app-backed-up">
								<Button variant="link" href={list}>
									{#if good}
										<RelativeTime iso={good.moment ?? good.created_at} />
									{:else if backups.reason === 'no_storage'}
										{m.backup_state_off()}
									{:else}
										{m.app_backup_none()}
									{/if}
								</Button>
								{#if trouble}<span class="text-danger-text">{trouble}</span>{/if}
							</dd>
						{/if}
					</dl>
					{#if app.volumes.length > 0 && stored.data === null}
						<!-- A server that is older than the console. -->
						<p class="px-5 py-3 text-[13px] text-gray-11">{m.apps_disks_not_backed_up()}</p>
					{/if}
				{/if}
				{#if live && app.notes.length > 0}
					<details class="group">
						<summary
							class="mx-5 my-3 w-fit cursor-pointer rounded-sm text-[13px] text-gray-11 outline-none select-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
						>
							{m.apps_differs()} ({formatNumber(app.notes.length)})
						</summary>
						<Findings findings={app.notes} tone="note" />
					</details>
				{/if}
			</div>
		{/if}
	</Card>
{/if}

<ConfirmDialog
	bind:open={updating}
	tone="default"
	title={m.apps_update_title({ name })}
	description={m.apps_update_text()}
	confirmLabel={m.apps_update()}
	onConfirm={() => update()}
/>
<ConfirmDialog
	bind:open={unprotected}
	title={m.app_update_without_title({ name })}
	description={m.app_update_without_text()}
	confirmLabel={m.app_update_without()}
	onConfirm={() => update({ without_backup: true })}
/>
<TypeToConfirm
	bind:open={dropOpen}
	title={m.apps_disk_delete_title({ name: dropping?.name ?? '' })}
	description={m.apps_disk_delete_text()}
	name={dropping?.name ?? ''}
	confirmLabel={m.action_delete()}
	onConfirm={drop}
/>
