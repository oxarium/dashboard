<script lang="ts">
	import { IN_CARD } from '#lib/components/data/table-in-card.js';
	import { toastFailure } from '#lib/components/common/failure-toast.js';
	import WaitingForBackend from '#lib/components/common/WaitingForBackend.svelte';
	import { notOnServer } from '#lib/api/errors.js';
	import { queryClient } from '#lib/api/query-client.js';
	import CopyButton from '#lib/components/common/CopyButton.svelte';
	import EmptyState from '#lib/components/common/EmptyState.svelte';
	import Monogram from '#lib/components/common/Monogram.svelte';
	import QueryError from '#lib/components/common/QueryError.svelte';
	import RelativeTime from '#lib/components/common/RelativeTime.svelte';
	import RowsSkeleton from '#lib/components/common/RowsSkeleton.svelte';
	import Card from '#lib/components/common/Card.svelte';
	import TypeToConfirm from '#lib/components/common/TypeToConfirm.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as DropdownMenu from '#lib/components/ui/dropdown-menu/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import * as Select from '#lib/components/ui/select/index.js';
	import * as Table from '#lib/components/ui/table/index.js';
	import { useShell } from '#lib/features/shell/context.svelte.js';
	import { countLabel, dayTime } from '#lib/i18n/format.js';
	import { m } from '#lib/paraglide/messages.js';
	import { cn } from '#lib/utils.js';
	import { goto } from '$app/navigation';
	import EllipsisIcon from '@lucide/svelte/icons/ellipsis';
	import PlusIcon from '@lucide/svelte/icons/plus';
	import SearchIcon from '@lucide/svelte/icons/search';
	import { createInfiniteQuery, createQuery, keepPreviousData } from '@tanstack/svelte-query';
	import { toast } from 'svelte-sonner';
	import { to } from '#lib/routes.js';
	import { attributesQuery, authKeys, projectAuthQuery } from './api';
	import {
		ACCOUNT_STATES,
		STATE_DOT,
		accountName,
		accountsQuery,
		banAccount,
		deleteAccount,
		stateLabel,
		unbanAccount,
		stateName,
		wayLabel,
		type Account,
		type AccountState
	} from './accounts';
	import AddUserDialog from './AddUserDialog.svelte';
	import BanDialog from './BanDialog.svelte';
	import ValueInput from './ValueInput.svelte';

	/** The accounts of this project: who signs in to its app, each with its state. */
	let { projectId }: { projectId: string } = $props();

	const shell = useShell();
	// One account's page and adding one: calls a server may not answer yet (types.ts).
	const accounts = $derived(shell.has('auth_accounts'));
	const admin = $derived(shell.can('admin'));

	let term = $state('');
	let search = $state('');
	let only = $state<AccountState | ''>('');
	// Search after a pause in typing, not on every key.
	$effect(() => {
		const value = term.trim();
		const timer = setTimeout(() => (search = value), 300);
		return () => clearTimeout(timer);
	});

	// Filter by one attribute's exact value (AT-05). Text is applied after a pause, like search.
	const attributes = createQuery(() => attributesQuery(projectId));
	const filterable = $derived((attributes.data ?? []).filter((a) => a.type !== 'json'));
	let attributeName = $state('');
	let valueTerm = $state('');
	let value = $state('');
	const attribute = $derived(filterable.find((a) => a.name === attributeName));
	$effect(() => {
		const next = valueTerm.trim();
		const timer = setTimeout(() => (value = next), 300);
		return () => clearTimeout(timer);
	});

	const settings = createQuery(() => projectAuthQuery(projectId));
	const users = createInfiniteQuery(() => ({
		...accountsQuery(projectId, { search, status: only, attribute: attribute?.name ?? '', value }),
		placeholderData: keepPreviousData
	}));
	// One source: the server's rows. While a new filter is asked, the old rows stay, dimmed.
	const list = $derived(users.data?.pages.flatMap((page) => page.data) ?? []);
	const filtered = $derived(Boolean(search || only || (attribute && value)));
	const stats = $derived(settings.data?.users);
	// One number for the card and the pager: the server's count of what the filters match, or the
	// project's count while nothing filters.
	const total = $derived(users.data?.pages[0]?.total ?? (filtered ? undefined : stats?.total));

	// An address tells two people of the same name apart: menus, dialogs and toasts use it.
	const address = (user: Account) => user.email ?? accountName(user);

	let adding = $state(false);
	const userHref = (id: string) => to.projectUser(shell.workspace?.slug ?? '', projectId, id);
	// What happened is a toast; the new account's page then shows its state.
	function added(account: Account, invited: boolean) {
		const email = account.email ?? accountName(account);
		toast.success(invited ? m.enduser_added_invite({ email }) : m.enduser_added_direct({ email }));
		void refresh();
		void goto(userHref(account.id));
	}

	let target = $state<Account>();
	let banOpen = $state(false);
	let deleteOpen = $state(false);

	const refresh = () => queryClient.invalidateQueries({ queryKey: authKeys.all(projectId) });

	// What a project's admin does to an account acts in this project only.
	const ref = (user: Account) => ({ projectId, userId: user.id });
	const projectName = $derived(shell.project?.name ?? '');

	async function ban(user: Account, reason: string, until: string | null) {
		const { held } = await banAccount(ref(user), { reason, until });
		void refresh();
		if (held) toast.info(m.enduser_held());
		else toast.success(m.enduser_banned_toast({ email: address(user) }));
	}
	async function unban(user: Account) {
		try {
			const { held } = await unbanAccount(ref(user));
			void refresh();
			if (held) toast.info(m.enduser_held());
			else toast.success(m.enduser_unbanned_toast({ email: address(user) }));
		} catch (error) {
			toastFailure(error);
		}
	}
	async function erase(user: Account, typed: string) {
		await deleteAccount(ref(user), typed);
		void refresh();
		toast.success(m.enduser_deleted_toast({ email: address(user) }));
	}
</script>

{#snippet standing(user: Account)}
	<span class={['dot', STATE_DOT[user.status]]} aria-hidden="true"></span>
	{stateLabel(user)}
{/snippet}

<!-- The accounts, full width: state is a column, the way to sign in has its own tab. -->
<Card
	title={m.enduser_tab_users()}
	count={total !== undefined && total > 0 ? countLabel(total) : undefined}
	flush
	class="min-w-0"
>
	{#snippet actions()}
		{#if admin && accounts && list.length > 0}
			<Button size="sm" onclick={() => (adding = true)}>
				<PlusIcon aria-hidden="true" />
				{m.enduser_add()}
			</Button>
		{/if}
	{/snippet}
	{#if users.isPending}
		<div class="p-5"><RowsSkeleton rows={6} columns={5} /></div>
	{:else if users.isError && notOnServer(users.error)}
		<div class="p-5"><WaitingForBackend name={m.enduser_tab_users()} /></div>
	{:else if users.isError}
		<div class="p-5"><QueryError error={users.error} retry={() => users.refetch()} /></div>
	{:else if list.length === 0 && !filtered}
		<div class="px-5 py-2">
			<EmptyState icon="users-round" title={m.enduser_empty()}>
				{#snippet action()}
					<div class="flex flex-wrap gap-2">
						{#if settings.data?.login_url}
							<CopyButton value={settings.data.login_url} label={m.enduser_copy_login()} />
						{/if}
						{#if admin && accounts}
							<Button size="sm" onclick={() => (adding = true)}>
								<PlusIcon aria-hidden="true" />
								{m.enduser_add()}
							</Button>
						{/if}
					</div>
				{/snippet}
			</EmptyState>
		</div>
	{:else}
		<div class="flex flex-wrap items-center gap-2 border-b border-line px-5 py-3">
			<div class="relative min-w-40 flex-1 sm:max-w-72">
				<SearchIcon
					class="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-gray-10"
					aria-hidden="true"
				/>
				<Input
					type="search"
					bind:value={term}
					aria-label={m.enduser_search()}
					placeholder={m.enduser_search()}
					maxlength={200}
					autocomplete="off"
					class="pl-8"
				/>
			</div>
			<Select.Root
				type="single"
				value={only}
				onValueChange={(next) => (only = next as AccountState | '')}
			>
				<Select.Trigger class="w-auto" aria-label={m.field_status()}>
					{stateName(only)}
				</Select.Trigger>
				<Select.Content>
					{#each ['', ...ACCOUNT_STATES] as const as option (option)}
						<Select.Item value={option} label={stateName(option)}>
							{#if option}
								<span class={['dot', STATE_DOT[option]]} aria-hidden="true"></span>
							{/if}
							{stateName(option)}
						</Select.Item>
					{/each}
				</Select.Content>
			</Select.Root>
			{#if filterable.length > 0}
				<Select.Root
					type="single"
					value={attributeName}
					onValueChange={(next) => {
						attributeName = next;
						valueTerm = value = '';
					}}
				>
					<Select.Trigger class="w-auto" aria-label={m.enduser_filter_attribute()}>
						{#if attribute}
							<span class="font-mono text-[13px]">{attribute.name}</span>
						{:else}
							{m.enduser_filter_any_attribute()}
						{/if}
					</Select.Trigger>
					<Select.Content>
						<Select.Item value="" label={m.enduser_filter_any_attribute()}>
							{m.enduser_filter_any_attribute()}
						</Select.Item>
						{#each filterable as option (option.id)}
							<Select.Item value={option.name} label={option.name}>
								<span class="font-mono text-[13px]">{option.name}</span>
							</Select.Item>
						{/each}
					</Select.Content>
				</Select.Root>
				{#if attribute}
					<div class="w-40">
						<span id="users-filter-value" class="sr-only">
							{m.enduser_filter_value({ name: attribute.name })}
						</span>
						<ValueInput
							id="users-filter-value-input"
							{attribute}
							bind:value={valueTerm}
							labelledby="users-filter-value"
							unset={m.enduser_filter_any_value()}
							placeholder={m.field_value()}
						/>
					</div>
				{/if}
			{/if}
		</div>

		{#if list.length === 0}
			<div class="px-5 py-2"><EmptyState title={m.enduser_empty_filtered()} /></div>
		{:else}
			<div class={cn('transition-opacity', users.isPlaceholderData && 'opacity-60')}>
				<Table.Root
					more={{
						has: users.hasNextPage,
						loading: users.isFetchingNextPage,
						load: () => users.fetchNextPage(),
						total
					}}
					class={IN_CARD}
				>
					<Table.Header>
						<Table.Row class="hover:bg-transparent">
							<Table.Head>{m.enduser_col_user()}</Table.Head>
							<Table.Head class="hidden sm:table-cell">{m.field_status()}</Table.Head>
							<Table.Head class="hidden md:table-cell">{m.enduser_col_method()}</Table.Head>
							<!-- The server sends the newest first: the column that order follows. -->
							<Table.Head class="hidden text-right sm:table-cell">{m.field_joined()}</Table.Head>
							<Table.Head class="hidden text-right sm:table-cell">
								{m.enduser_col_seen()}
							</Table.Head>
							{#if admin}
								<Table.Head class="w-12">
									<span class="sr-only">{m.field_actions()}</span>
								</Table.Head>
							{/if}
						</Table.Row>
					</Table.Header>
					<Table.Body>
						{#each list as user (user.id)}
							<Table.Row>
								<Table.Cell>
									<div class="flex min-w-0 items-center gap-3">
										<Monogram
											name={accountName(user)}
											seed={user.id}
											class={cn('size-8 text-[13px]', user.status === 'banned' && 'grayscale')}
										/>
										<div class="grid min-w-0 leading-tight">
											{#if accounts}
												<a
													href={userHref(user.id)}
													class={cn(
														'truncate rounded font-medium underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring',
														!user.name && !user.email && 'text-gray-11'
													)}
												>
													{accountName(user)}
												</a>
											{:else}
												<span
													class={cn(
														'truncate font-medium',
														!user.name && !user.email && 'text-gray-11'
													)}
												>
													{accountName(user)}
												</span>
											{/if}
											{#if user.name && user.email}
												<span class="truncate text-sm text-gray-11">{user.email}</span>
											{/if}
											<!-- On a phone the state is under the name, which then has the row. -->
											<span
												class="flex items-center gap-2 pt-1 text-sm whitespace-normal sm:hidden"
											>
												{@render standing(user)}
											</span>
										</div>
									</div>
								</Table.Cell>
								<Table.Cell class="hidden sm:table-cell">
									<span
										class="inline-flex items-center gap-2 whitespace-nowrap"
										data-testid="account-state"
										data-tooltip={user.ban?.reason ?? undefined}
									>
										{@render standing(user)}
									</span>
								</Table.Cell>
								<Table.Cell class="hidden text-gray-11 md:table-cell">
									{user.methods.map(wayLabel).join(', ')}
								</Table.Cell>
								<Table.Cell class="hidden text-right text-gray-11 tabular-nums sm:table-cell">
									{dayTime(user.joined_at)}
								</Table.Cell>
								<Table.Cell class="hidden text-right text-gray-11 sm:table-cell">
									{#if user.last_seen_at}
										<RelativeTime iso={user.last_seen_at} />
									{:else}
										{m.enduser_never_seen()}
									{/if}
								</Table.Cell>
								{#if admin}
									<Table.Cell class="text-right">
										<DropdownMenu.Root>
											<DropdownMenu.Trigger>
												{#snippet child({ props })}
													<Button
														{...props}
														variant="ghost"
														size="icon-sm"
														aria-label="{m.field_actions()}: {address(user)}"
													>
														<EllipsisIcon aria-hidden="true" />
													</Button>
												{/snippet}
											</DropdownMenu.Trigger>
											<DropdownMenu.Content align="end">
												{#if user.ban?.everywhere}
													<!-- The workspace's ban is lifted on the person's page only. -->
												{:else if user.status === 'banned'}
													<DropdownMenu.Item onSelect={() => unban(user)}>
														{m.enduser_unban()}
													</DropdownMenu.Item>
												{:else}
													<DropdownMenu.Item
														onSelect={() => {
															target = user;
															banOpen = true;
														}}
													>
														{m.enduser_ban()}
													</DropdownMenu.Item>
												{/if}
												<DropdownMenu.Separator />
												<DropdownMenu.Item
													variant="destructive"
													onSelect={() => {
														target = user;
														deleteOpen = true;
													}}
												>
													{m.acct_delete()}
												</DropdownMenu.Item>
											</DropdownMenu.Content>
										</DropdownMenu.Root>
									</Table.Cell>
								{/if}
							</Table.Row>
						{/each}
					</Table.Body>
				</Table.Root>
			</div>
		{/if}
	{/if}
</Card>

<AddUserDialog
	bind:open={adding}
	{projectId}
	{userHref}
	minPassword={settings.data?.api_auth?.password_min_length ?? 10}
	onAdded={added}
/>

{#if target}
	{@const user = target}
	<BanDialog
		bind:open={banOpen}
		email={address(user)}
		body={m.acct_ban_body({ project: projectName })}
		onBan={(reason, until) => ban(user, reason, until)}
	/>
	<TypeToConfirm
		bind:open={deleteOpen}
		title={m.enduser_delete_title({ email: address(user) })}
		description={m.acct_delete_body({ project: projectName })}
		name={user.email ?? user.id}
		confirmLabel={m.acct_delete()}
		onConfirm={(typed) => erase(user, typed)}
	/>
{/if}
