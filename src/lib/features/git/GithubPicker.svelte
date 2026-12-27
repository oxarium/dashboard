<script lang="ts">
	import { Button } from '#lib/components/ui/button/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { Label } from '#lib/components/ui/label/index.js';
	import * as Select from '#lib/components/ui/select/index.js';
	import { Skeleton } from '#lib/components/ui/skeleton/index.js';
	import {
		repositoriesQuery,
		type GithubInstallation,
		type GithubRepository
	} from '#lib/features/compute/deploys-api.js';
	import { m } from '#lib/paraglide/messages.js';
	import { cn } from '#lib/utils.js';
	import LockIcon from '@lucide/svelte/icons/lock';
	import SearchIcon from '@lucide/svelte/icons/search';
	import { createInfiniteQuery, keepPreviousData } from '@tanstack/svelte-query';

	/** One repository out of those that the GitHub App may read, account by account. */
	let {
		workspaceId,
		accounts,
		current,
		chosen = $bindable(),
		oninstall
	}: {
		workspaceId: string;
		accounts: readonly GithubInstallation[];
		/** What is linked now. */
		current?: { installation_id: number | null; repository: string } | null;
		chosen: { account: number; repository: GithubRepository | null } | undefined;
		/** To GitHub, to let the app into one account more. */
		oninstall: () => void;
	} = $props();

	let term = $state('');
	let q = $state('');
	$effect(() => {
		const value = term.trim();
		const timer = setTimeout(() => (q = value), 250);
		return () => clearTimeout(timer);
	});

	const account = $derived(
		accounts.find((a) => a.installation_id === chosen?.account) ??
			accounts.find((a) => a.installation_id === current?.installation_id) ??
			accounts[0]!
	);
	const repositories = createInfiniteQuery(() => ({
		...repositoriesQuery(workspaceId, account.installation_id, q),
		placeholderData: keepPreviousData
	}));
	const list = $derived(repositories.data?.pages.flatMap((p) => p.data) ?? []);
	const selected = $derived(chosen?.repository?.full_name ?? current?.repository);
	// What is linked already needs its default branch as well, once the list knows it.
	$effect(() => {
		if (chosen?.repository) return;
		const known = list.find((r) => r.full_name === current?.repository) ?? null;
		if (chosen?.account !== account.installation_id || known)
			chosen = { account: account.installation_id, repository: known };
	});
</script>

<div class="grid gap-1.5">
	<div class="flex items-baseline">
		<Label id="repository-account-label" class="flex-1">{m.deploys_account()}</Label>
		<button
			type="button"
			class="rounded text-[13px] text-accent-text underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
			onclick={oninstall}
		>
			{m.deploys_install_another()}
		</button>
	</div>
	<Select.Root
		type="single"
		value={String(account.installation_id)}
		onValueChange={(value) => (chosen = { account: Number(value), repository: null })}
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
							? 'bg-card font-medium'
							: 'text-gray-11 hover:text-foreground'
					)}
				>
					<input
						type="radio"
						name="repository"
						value={repository.full_name}
						checked={selected === repository.full_name}
						class="sr-only"
						onchange={() => (chosen = { account: account.installation_id, repository })}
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
