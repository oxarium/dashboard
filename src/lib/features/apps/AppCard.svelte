<script lang="ts">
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
	import { IN_FLIGHT, servicesQuery, type DeploymentStatus } from '#lib/features/compute/api.js';
	import { asksAgain } from '#lib/features/compute/choice.svelte.js';
	import { createDeployment } from '#lib/features/compute/definitions-api.js';
	import { deploymentFailure, serviceStatusView } from '#lib/features/compute/status.js';
	import StatusBadge from '#lib/features/fleet/StatusBadge.svelte';
	import { bytes } from '#lib/features/fleet/units.js';
	import { useShell } from '#lib/features/shell/context.svelte.js';
	import { formatNumber } from '#lib/i18n/format.js';
	import { getLocale } from '#lib/i18n/locale.js';
	import { m } from '#lib/paraglide/messages.js';
	import { patient } from '#lib/patient.js';
	import { to, withQuery } from '#lib/routes.js';
	import type { ResolvedPathname } from '$app/types';
	import EyeIcon from '@lucide/svelte/icons/eye';
	import EyeOffIcon from '@lucide/svelte/icons/eye-off';
	import { createQuery } from '@tanstack/svelte-query';
	import { toast } from 'svelte-sonner';
	import Findings from './Findings.svelte';
	import LifeRows from './LifeRows.svelte';
	import { deleteAppVolume, projectAppQuery, refreshApp, type ProjectApp } from './api';
	import { appDisks } from './backups';
	import { useLife } from './life.svelte.js';
	import { textsIn } from './model';
	import { RepositoryFile } from './repository-file.svelte.js';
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
	/** Somebody has sent its file, so it is changed here. One of a repository is changed there. */
	const editable = $derived(app?.slug === null && !app.file);
	const services = createQuery(() => ({
		...servicesQuery(environmentId),
		// Until everything answers the list moves by itself.
		refetchInterval: !live && latest && IN_FLIGHT.has(latest.status) ? 1_500 : false
	}));
	/** Those that are there to run: one that has done its work is not missing. */
	const lasting = $derived((services.data ?? []).filter((one) => !one.ended));
	const running = $derived(lasting.filter((one) => one.status === 'running').length);
	const failed = $derived(!live && latest?.status === 'failed');

	const refresh = () => refreshApp(project.id, environmentId);
	const holder = $derived(appDisks(project.id, environmentId));
	const life = useLife(() => ({ holder, live, latest, services: services.data, refresh }));
	const list = $derived(to.projectBackups(ws.slug, project.id));
	/** What its repository's file asks before the first version can run, or runs before it. */
	const file = new RepositoryFile(
		() => ws.id,
		() =>
			failed && developer && latest && app?.file && asksAgain(latest.status_message)
				? { deployment: latest.id, path: app.file }
				: null
	);
	const loadQuestions = patient(() => import('./FileQuestions.svelte'));

	let shown = $state(false);
	let updating = $state(false);
	let retrying = $state(false);
	let dropping = $state<ProjectApp['volumes'][number] | null>(null);
	let dropOpen = $state(false);

	/** The same install once more, with the variables as they are now and what was answered here. */
	async function retry() {
		retrying = true;
		try {
			await file.send(async (chosen) => {
				if (!chosen) return life.update();
				await createDeployment(environmentId, { type: 'git', ...chosen });
				await refresh();
			});
		} catch (error) {
			toastFailure(error);
		} finally {
			retrying = false;
		}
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
			? `${formatNumber(running)}/${formatNumber(lasting.length)}`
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
					<Button size="sm" disabled={retrying} onclick={retry}>
						{file.answered ? m.missing_save_retry() : m.action_retry()}
					</Button>
				{/if}
			</div>
		{/snippet}
		{#if failed && latest}
			<p class="border-b border-line px-5 py-3 text-sm text-danger-text" role="alert">
				{deploymentFailure(latest.status_message as Failure, shell.cloud) ?? m.error_unknown()}
			</p>
			{#if file.open}
				{#await loadQuestions() then { default: FileQuestions }}
					<FileQuestions
						{file}
						fresh
						onsubmit={() => void retry()}
						class="border-b border-line px-5 py-4"
					/>
				{/await}
			{/if}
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
								: serviceStatusView(service)}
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
			{#if live && developer && app && !life.coming && !life.lost && !life.restoring}
				{#if app.update}
					<Button size="sm" variant="outline" onclick={() => (updating = true)}>
						{m.apps_update()}
					</Button>
				{:else if editable}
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
			<LifeRows
				{life}
				{holder}
				{name}
				backups={list}
				mayStart={developer}
				mayRestore={admin}
				file={editable
					? withQuery(to.appsCompose(ws.slug), { project: project.id, without_backup: '1' })
					: undefined}
				onchange={refresh}
			/>
			<div class="divide-y divide-line" data-testid="app-card">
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
				{#if live && (app.file || app.databases.length > 0 || app.volumes.length > 0)}
					<dl class={[FACTS, 'px-5 py-4']}>
						{#if app.file}
							<dt class={TERM}>{m.apps_compose_file()}</dt>
							<dd class="truncate font-mono text-[13px]">{app.file}</dd>
						{/if}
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
						{#if life.backups && app.volumes.length > 0}
							<dt class={TERM}>{m.nav_backups()}</dt>
							<dd class="flex min-w-0 flex-wrap items-center gap-x-2" data-testid="app-backed-up">
								<Button variant="link" href={list}>
									{#if life.good}
										<RelativeTime iso={life.good.moment ?? life.good.created_at} />
									{:else if life.backups.reason === 'no_storage'}
										{m.backup_state_off()}
									{:else}
										{m.app_backup_none()}
									{/if}
								</Button>
								{#if life.trouble}<span class="text-danger-text">{life.trouble}</span>{/if}
							</dd>
						{/if}
					</dl>
					{#if app.volumes.length > 0 && life.neverBackedUp}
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
	onConfirm={() => life.update()}
/>
<TypeToConfirm
	bind:open={dropOpen}
	title={m.apps_disk_delete_title({ name: dropping?.name ?? '' })}
	description={m.apps_disk_delete_text()}
	name={dropping?.name ?? ''}
	confirmLabel={m.action_delete()}
	onConfirm={drop}
/>
