<script lang="ts">
	import Card from '#lib/components/common/Card.svelte';
	import { patient } from '#lib/patient.js';
	import { toastFailure } from '#lib/components/common/failure-toast.js';
	import { describeError, notOnServer } from '#lib/api/errors.js';
	import { queryClient } from '#lib/api/query-client.js';
	import ConfirmDialog from '#lib/components/common/ConfirmDialog.svelte';
	import QueryError from '#lib/components/common/QueryError.svelte';
	import Switch from '#lib/components/common/Switch.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import * as Select from '#lib/components/ui/select/index.js';
	import { Skeleton } from '#lib/components/ui/skeleton/index.js';
	import { pagesOf } from '#lib/features/git/address.js';
	import AccessRow from '#lib/features/git/AccessRow.svelte';
	import PushRow from '#lib/features/git/PushRow.svelte';
	import { useShell } from '#lib/features/shell/context.svelte.js';
	import { formatNumber } from '#lib/i18n/format.js';
	import { m } from '#lib/paraglide/messages.js';
	import { createQuery } from '@tanstack/svelte-query';
	import { toast } from 'svelte-sonner';
	import RegistriesCard from './RegistriesCard.svelte';
	import {
		deployKeys,
		deploySettingsQuery,
		repositoryQuery,
		unlinkRepository,
		updateDeploySettings,
		type PreviewMode,
		type SandboxUse,
		type UpdateDeploySettings
	} from './deploys-api';

	/** How this project deploys: its repository, who may release to production, and previews. */
	let { projectId, workspaceId }: { projectId: string; workspaceId: string } = $props();

	const shell = useShell();
	const admin = $derived(shell.can('admin'));
	const linkable = $derived(shell.has('github') || shell.has('git'));
	const offered = $derived(shell.has('deploys'));
	/** What a compose file lists has no previews. */
	const previews = $derived(!shell.project?.app);
	const settings = createQuery(() => ({ ...deploySettingsQuery(projectId), enabled: offered }));
	const repository = createQuery(() => ({
		...repositoryQuery(projectId),
		enabled: offered && linkable
	}));

	const PREVIEWS: Record<PreviewMode, () => string> = {
		pull_requests: m.deploys_previews_pull_requests,
		all_branches: m.deploys_previews_all_branches,
		off: m.deploys_previews_off
	};

	// Each setting applies at once; the answer replaces what is shown.
	let saving = $state(false);
	const save = async (body: UpdateDeploySettings) =>
		queryClient.setQueryData(
			deployKeys.settings(projectId),
			await updateDeploySettings(projectId, body)
		);
	async function change(body: UpdateDeploySettings) {
		saving = true;
		try {
			await save(body);
		} catch (error) {
			toastFailure(error);
		} finally {
			saving = false;
		}
	}

	const SANDBOXES: Record<SandboxUse, () => string> = {
		off: m.deploys_sandboxes_off,
		people: m.deploys_sandboxes_people,
		people_and_app: m.deploys_sandboxes_app
	};
	/** Less than now: what is no longer allowed ends at once, so it is asked first. */
	let fewer = $state<Exclude<SandboxUse, 'people_and_app'>>('off');
	let fewerOpen = $state(false);
	function allow(use: SandboxUse) {
		const order = Object.keys(SANDBOXES);
		if (
			use === 'people_and_app' ||
			order.indexOf(use) >= order.indexOf(settings.data?.sandboxes ?? 'off')
		) {
			void change({ sandboxes: use });
			return;
		}
		fewer = use;
		fewerOpen = true;
	}

	// Follows the saved value until the person types.
	let ttl = $derived(String(settings.data?.preview_ttl_days ?? ''));
	let ttlError = $state<string>();
	function commitTtl() {
		const days = Number(ttl);
		if (!/^\d{1,2}$/.test(ttl.trim()) || days < 1 || days > 90) {
			ttlError = m.deploys_ttl_invalid();
			return;
		}
		ttlError = undefined;
		if (days !== settings.data?.preview_ttl_days) void change({ preview_ttl_days: days });
	}

	const source = $derived(
		shell.environments.find((e) => e.id === settings.data?.preview_variables_from)
	);

	let linking = $state(false);
	let linkWanted = $state(false);
	const loadDialog = patient(() => import('./LinkRepositoryDialog.svelte'), true);
	function openLink() {
		linkWanted = true;
		linking = true;
	}

	let unlinkOpen = $state(false);
	async function unlink() {
		const name = repository.data?.repository ?? '';
		await unlinkRepository(projectId);
		queryClient.setQueryData(deployKeys.repository(projectId), null);
		toast.success(m.deploys_repository_unlinked({ repository: name }));
	}
</script>

<!-- Nothing to set up on a server without this part. -->
{#if offered && !notOnServer(settings.error)}
	<Card title={m.deploys_title()} flush>
		<div class="px-5 [&>*:first-child]:border-t-0">
			{#if linkable}
				<div class="flex flex-wrap items-center gap-x-3 gap-y-2 border-t border-line py-3.5">
					{#if repository.isPending}
						<Skeleton class="h-5 w-48" />
					{:else if repository.isError}
						<p class="flex-1 text-sm text-danger-text">{describeError(repository.error)}</p>
					{:else if repository.data}
						{@const link = repository.data}
						<div class="grid min-w-0 flex-1 leading-tight">
							<a
								href={link.git
									? pagesOf(link.git.url)?.repository
									: `https://github.com/${link.repository}`}
								target="_blank"
								rel="noreferrer"
								class="w-fit max-w-full truncate rounded font-mono text-[13px] font-medium underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
							>
								{link.repository}
							</a>
							<span class="flex flex-wrap gap-x-4 text-[13px] text-gray-11">
								<span>
									{m.deploys_branch_to_production({
										branch: link.production_branch ?? m.git_branch_default()
									})}
								</span>
								{#if previews}
									<span>{m.deploys_previews()}: {PREVIEWS[link.previews]().toLowerCase()}</span>
								{/if}
							</span>
						</div>
						{#if admin}
							<div class="flex gap-2">
								<Button variant="outline" size="sm" onpointerenter={loadDialog} onclick={openLink}>
									{m.deploys_repository_change()}
								</Button>
								<Button variant="outline" size="sm" onclick={() => (unlinkOpen = true)}>
									{m.deploys_repository_unlink()}
								</Button>
							</div>
						{/if}
					{:else}
						<p class="min-w-0 flex-1 text-sm text-gray-11">{m.deploys_repository_none()}</p>
						{#if admin}
							<Button variant="outline" size="sm" onpointerenter={loadDialog} onclick={openLink}>
								{m.deploys_repository_connect()}
							</Button>
						{/if}
					{/if}
				</div>
				{#if repository.data?.git}
					{@const { git } = repository.data}
					<AccessRow {projectId} {git} {admin} />
					<PushRow {projectId} {git} {admin} class="border-t border-line py-3.5" />
				{/if}
			{/if}

			{#if settings.isPending}
				<div class="grid gap-3 border-t border-line py-4" aria-busy="true">
					<Skeleton class="h-6" /><Skeleton class="h-6" /><Skeleton class="h-6" />
				</div>
			{:else if settings.isError}
				<div class="border-t border-line py-5">
					<QueryError error={settings.error} retry={() => settings.refetch()} />
				</div>
			{:else}
				{@const data = settings.data}
				<div class="flex items-center gap-4 border-t border-line py-3.5">
					<span id="deploys-approval" class="flex-1 text-sm">{m.deploys_approval()}</span>
					<Switch
						checked={data.production_deploys === 'approval'}
						labelledby="deploys-approval"
						disabled={!admin || saving}
						onchange={(on) => change({ production_deploys: on ? 'approval' : 'auto' })}
					/>
				</div>
				<div class="flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-line py-3">
					<span id="deploys-variables" class="min-w-40 flex-1 text-sm">
						{m.deploys_preview_variables()}
					</span>
					<Select.Root
						type="single"
						value={data.preview_variables_from ?? ''}
						disabled={!admin || saving}
						onValueChange={(value) => change({ preview_variables_from: value || null })}
					>
						<Select.Trigger class="w-auto" aria-labelledby="deploys-variables">
							{#if source}
								<span class="font-mono text-[13px]">{source.name}</span>
							{:else}
								{m.deploys_preview_variables_none()}
							{/if}
						</Select.Trigger>
						<Select.Content>
							<Select.Item value="" label={m.deploys_preview_variables_none()}>
								{m.deploys_preview_variables_none()}
							</Select.Item>
							{#each shell.environments as env (env.id)}
								<Select.Item value={env.id} label={env.name}>
									<span class="font-mono text-[13px]">{env.name}</span>
								</Select.Item>
							{/each}
						</Select.Content>
					</Select.Root>
				</div>
				<div class="grid gap-1.5 border-t border-line py-3">
					<div class="flex flex-wrap items-center gap-x-4 gap-y-2">
						<label for="deploys-ttl" class="min-w-40 flex-1 text-sm font-medium">
							{m.deploys_preview_ttl()}
						</label>
						<div class="flex items-center gap-2">
							<Input
								id="deploys-ttl"
								bind:value={ttl}
								inputmode="numeric"
								maxlength={2}
								autocomplete="off"
								disabled={!admin || saving}
								aria-invalid={ttlError ? true : undefined}
								aria-describedby={ttlError ? 'deploys-ttl-error' : 'deploys-ttl-unit'}
								class="w-14 text-right tabular-nums"
								onchange={commitTtl}
								oninput={() => (ttlError = undefined)}
							/>
							<span id="deploys-ttl-unit" class="text-sm text-gray-11">{m.deploys_days()}</span>
						</div>
					</div>
					{#if ttlError}
						<p id="deploys-ttl-error" class="text-right text-sm text-danger-text" role="alert">
							{ttlError}
						</p>
					{/if}
					<p class="text-[13px] text-gray-11">
						{m.deploys_preview_limit({ count: formatNumber(data.preview_limit) })}
					</p>
				</div>
				{#if shell.has('sandboxes') && data.sandboxes}
					<div class="grid gap-1.5 border-t border-line py-3">
						<div class="flex flex-wrap items-center gap-x-4 gap-y-2">
							<span id="deploys-sandboxes" class="min-w-40 flex-1 text-sm">
								{m.sandboxes_title()}
							</span>
							<Select.Root
								type="single"
								bind:value={() => data.sandboxes, (use) => use && allow(use)}
								disabled={!admin || saving}
							>
								<Select.Trigger class="w-auto" aria-labelledby="deploys-sandboxes">
									{SANDBOXES[data.sandboxes]()}
								</Select.Trigger>
								<Select.Content>
									{#each Object.entries(SANDBOXES) as [use, label] (use)}
										<Select.Item value={use} label={label()}>{label()}</Select.Item>
									{/each}
								</Select.Content>
							</Select.Root>
						</div>
						{#if data.sandboxes === 'people_and_app'}
							<p class="text-[13px] text-gray-11">{m.deploys_sandboxes_app_note()}</p>
						{/if}
					</div>
				{/if}
			{/if}
		</div>
	</Card>
{/if}

<RegistriesCard {projectId} />

{#if linkWanted && admin}
	{#await loadDialog() then { default: LinkRepositoryDialog }}
		<LinkRepositoryDialog
			bind:open={linking}
			{projectId}
			{workspaceId}
			current={repository.data ?? null}
		/>
	{/await}
{/if}
<ConfirmDialog
	bind:open={fewerOpen}
	title={fewer === 'off' ? m.deploys_sandboxes_off_title() : m.deploys_sandboxes_app_off_title()}
	description={fewer === 'off'
		? m.deploys_sandboxes_off_text()
		: m.deploys_sandboxes_app_off_text()}
	confirmLabel={m.deploys_sandboxes_turn_off()}
	onConfirm={() => save({ sandboxes: fewer })}
/>
{#if repository.data}
	<ConfirmDialog
		bind:open={unlinkOpen}
		title={m.deploys_repository_unlink_title({ repository: repository.data.repository })}
		description={m.deploys_repository_unlink_body()}
		confirmLabel={m.deploys_repository_unlink()}
		onConfirm={unlink}
	/>
{/if}
