<script lang="ts">
	import { queryClient } from '#lib/api/query-client.js';
	import FormError from '#lib/components/common/FormError.svelte';
	import { FormController } from '#lib/components/common/form.svelte.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { Label } from '#lib/components/ui/label/index.js';
	import * as Select from '#lib/components/ui/select/index.js';
	import { Skeleton } from '#lib/components/ui/skeleton/index.js';
	import { useShell } from '#lib/features/shell/context.svelte.js';
	import { m } from '#lib/paraglide/messages.js';
	import { to } from '#lib/routes.js';
	import { cn } from '#lib/utils.js';
	import LockIcon from '@lucide/svelte/icons/lock';
	import SearchIcon from '@lucide/svelte/icons/search';
	import { createInfiniteQuery, createQuery, keepPreviousData } from '@tanstack/svelte-query';
	import { toast } from 'svelte-sonner';
	import {
		deployKeys,
		installationsQuery,
		linkRepository,
		PREVIEW_MODES,
		repositoriesQuery,
		type GithubRepository,
		type PreviewMode,
		type RepositoryLink
	} from './deploys-api';
	import { safeInstallUrl } from './install-url';

	/** Pick the repository whose pushes deploy this project. `current` prefills a change. */
	let {
		open = $bindable(false),
		projectId,
		workspaceId,
		current
	}: {
		open?: boolean;
		projectId: string;
		workspaceId: string;
		current: RepositoryLink | null;
	} = $props();

	const PREVIEWS: Record<PreviewMode, () => string> = {
		pull_requests: m.deploys_previews_pull_requests,
		all_branches: m.deploys_previews_all_branches,
		off: m.deploys_previews_off
	};

	const installations = createQuery(() => ({
		...installationsQuery(workspaceId),
		enabled: open
	}));
	const accounts = $derived(installations.data?.configured ? installations.data.data : []);

	let installationId = $state<number>();
	let term = $state('');
	let q = $state('');
	let chosen = $state<GithubRepository>();
	let branch = $state('');
	let previews = $state<PreviewMode>('pull_requests');
	let formEl = $state<HTMLFormElement | null>(null);
	const form = new FormController(() => formEl);

	// Start from what is linked now, or from the only account there is.
	$effect(() => {
		if (!open) {
			term = '';
			chosen = undefined;
			return;
		}
		branch = current?.production_branch ?? '';
		previews = current?.previews ?? 'pull_requests';
	});
	const account = $derived(
		accounts.find((a) => a.installation_id === installationId) ??
			accounts.find((a) => a.installation_id === current?.installation_id) ??
			accounts[0]
	);
	$effect(() => {
		const value = term.trim();
		const timer = setTimeout(() => (q = value), 250);
		return () => clearTimeout(timer);
	});

	const repositories = createInfiniteQuery(() => ({
		...repositoriesQuery(workspaceId, account?.installation_id ?? 0, q),
		enabled: open && account !== undefined,
		placeholderData: keepPreviousData
	}));
	const list = $derived(repositories.data?.pages.flatMap((p) => p.data) ?? []);
	const selected = $derived(chosen?.full_name ?? current?.repository);
	const defaultBranch = $derived(
		chosen?.default_branch ?? list.find((r) => r.full_name === selected)?.default_branch
	);

	function install() {
		if (!installations.data?.configured) return;
		const url = safeInstallUrl(installations.data.installUrl, location.origin);
		if (url) location.assign(url);
	}

	async function submit(event: SubmitEvent) {
		event.preventDefault();
		if (!account) return;
		if (!selected) {
			form.error = m.deploys_repository_pick();
			return;
		}
		await form.run(async () => {
			const link = await linkRepository(projectId, {
				installation_id: account.installation_id,
				repository: selected,
				production_branch: branch.trim() || null,
				previews
			});
			queryClient.setQueryData(deployKeys.repository(projectId), link);
			toast.success(m.deploys_repository_linked({ repository: link.repository }));
			open = false;
		});
	}
	const shell = useShell();
</script>

<Dialog.Root bind:open>
	<Dialog.Content class="sm:max-w-md">
		<form bind:this={formEl} onsubmit={submit} novalidate class="grid gap-4">
			<Dialog.Header>
				<Dialog.Title>{m.deploys_repository_connect()}</Dialog.Title>
			</Dialog.Header>

			{#if installations.isPending}
				<div class="grid gap-2" aria-busy="true">
					<Skeleton class="h-9" />
					<Skeleton class="h-40" />
				</div>
			{:else if installations.isError}
				<FormError message={installations.error.message} />
			{:else if !installations.data.configured}
				<p
					class="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg well px-3 py-2.5 text-sm text-gray-11"
				>
					<span class="flex-1">{m.deploys_no_app()}</span>
					{#if shell.operator}
						<a
							href={to.serversGithub()}
							class="rounded font-medium text-accent-text underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
						>
							{m.deploys_no_app_register()}
						</a>
					{/if}
				</p>
			{:else if accounts.length === 0 || !account}
				<div class="flex justify-center hollow rounded-xl px-4 py-8">
					<Button type="button" onclick={install}>{m.deploys_install()}</Button>
				</div>
			{:else}
				<FormError message={form.error} />
				<div class="grid gap-1.5">
					<div class="flex items-baseline">
						<Label id="repository-account-label" class="flex-1">{m.deploys_account()}</Label>
						<button
							type="button"
							class="rounded text-[13px] text-accent-text underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
							onclick={install}
						>
							{m.deploys_install_another()}
						</button>
					</div>
					<Select.Root
						type="single"
						value={String(account.installation_id)}
						onValueChange={(value) => {
							installationId = Number(value);
							chosen = undefined;
						}}
					>
						<Select.Trigger class="w-full" aria-labelledby="repository-account-label">
							{account.account_login}
						</Select.Trigger>
						<Select.Content>
							{#each accounts as option (option.installation_id)}
								<Select.Item value={String(option.installation_id)} label={option.account_login}>
									{option.account_login}
									{#if option.suspended}
										<span class="text-xs text-warning-text">{m.deploys_suspended()}</span>
									{/if}
								</Select.Item>
							{/each}
						</Select.Content>
					</Select.Root>
				</div>

				<fieldset class="grid gap-1.5">
					<legend class="mb-1.5 text-sm font-medium">{m.deploys_repository()}</legend>
					<div class="relative">
						<SearchIcon
							class="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-gray-10"
							aria-hidden="true"
						/>
						<Input
							type="search"
							bind:value={term}
							aria-label={m.deploys_search_repositories()}
							placeholder={m.deploys_search_repositories()}
							maxlength={100}
							autocomplete="off"
							class="pl-8"
						/>
					</div>
					<div
						class={cn(
							'max-h-48 overflow-y-auto rounded-lg well p-1 transition-opacity',
							repositories.isPlaceholderData && 'opacity-60'
						)}
					>
						{#if repositories.isPending}
							<div class="grid gap-1 p-1" aria-busy="true">
								<Skeleton class="h-7" /><Skeleton class="h-7" /><Skeleton class="h-7" />
							</div>
						{:else if list.length === 0}
							<p class="px-2 py-4 text-center text-sm text-gray-11">
								{m.deploys_repositories_empty()}
							</p>
						{:else}
							{#each list as repository (repository.full_name)}
								<label
									class={cn(
										'flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-[13px] has-focus-visible:ring-2 has-focus-visible:ring-ring',
										selected === repository.full_name
											? 'bg-card font-medium shadow-[var(--elev-xs),var(--edge)]'
											: 'text-gray-11 hover:text-foreground'
									)}
								>
									<input
										type="radio"
										name="repository"
										value={repository.full_name}
										checked={selected === repository.full_name}
										class="sr-only"
										onchange={() => {
											chosen = repository;
											form.error = undefined;
										}}
									/>
									<span class="min-w-0 flex-1 truncate font-mono">{repository.full_name}</span>
									{#if repository.private}
										<LockIcon class="size-3.5 shrink-0 text-gray-10" aria-hidden="true" />
										<span class="sr-only">{m.deploys_private()}</span>
									{/if}
								</label>
							{/each}
							{#if repositories.hasNextPage}
								<Button
									type="button"
									variant="ghost"
									size="sm"
									class="mt-1 w-full"
									disabled={repositories.isFetchingNextPage}
									onclick={() => repositories.fetchNextPage()}
								>
									{m.action_load_more()}
								</Button>
							{/if}
						{/if}
					</div>
				</fieldset>

				<div class="grid gap-4 sm:grid-cols-2">
					<div class="grid content-start gap-1.5">
						<Label for="repository-branch">{m.deploys_production_branch()}</Label>
						<Input
							id="repository-branch"
							bind:value={branch}
							placeholder={defaultBranch
								? m.deploys_branch_default({ branch: defaultBranch })
								: undefined}
							maxlength={255}
							autocomplete="off"
							autocapitalize="none"
							spellcheck={false}
							class="font-mono text-[13px]"
						/>
					</div>
					<div class="grid content-start gap-1.5">
						<Label id="repository-previews-label">{m.deploys_previews()}</Label>
						<Select.Root
							type="single"
							value={previews}
							onValueChange={(value) => (previews = value as PreviewMode)}
						>
							<Select.Trigger class="w-full" aria-labelledby="repository-previews-label">
								{PREVIEWS[previews]()}
							</Select.Trigger>
							<Select.Content>
								{#each PREVIEW_MODES as option (option)}
									<Select.Item value={option} label={PREVIEWS[option]()}>
										{PREVIEWS[option]()}
									</Select.Item>
								{/each}
							</Select.Content>
						</Select.Root>
					</div>
				</div>
			{/if}

			<Dialog.Footer>
				<Dialog.Close>
					{#snippet child({ props })}
						<Button {...props} type="button" variant="outline">{m.action_cancel()}</Button>
					{/snippet}
				</Dialog.Close>
				{#if account}
					<Button type="submit" disabled={form.pending}>
						{form.pending ? m.state_working() : m.deploys_connect()}
					</Button>
				{/if}
			</Dialog.Footer>
		</form>
	</Dialog.Content>
</Dialog.Root>
