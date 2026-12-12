<script lang="ts">
	import { describeError } from '#lib/api/errors.js';
	import { queryClient } from '#lib/api/query-client.js';
	import ConfirmDialog from '#lib/components/common/ConfirmDialog.svelte';
	import CopyButton from '#lib/components/common/CopyButton.svelte';
	import EmptyState from '#lib/components/common/EmptyState.svelte';
	import Monogram from '#lib/components/common/Monogram.svelte';
	import QueryError from '#lib/components/common/QueryError.svelte';
	import RelativeTime from '#lib/components/common/RelativeTime.svelte';
	import RowsSkeleton from '#lib/components/common/RowsSkeleton.svelte';
	import TypeToConfirm from '#lib/components/common/TypeToConfirm.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as DropdownMenu from '#lib/components/ui/dropdown-menu/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import * as Select from '#lib/components/ui/select/index.js';
	import * as Table from '#lib/components/ui/table/index.js';
	import { useShell } from '#lib/features/shell/context.svelte.js';
	import { formatNumber } from '#lib/i18n/format.js';
	import { m } from '#lib/paraglide/messages.js';
	import { cn } from '#lib/utils.js';
	import EllipsisIcon from '@lucide/svelte/icons/ellipsis';
	import SearchIcon from '@lucide/svelte/icons/search';
	import UsersIcon from '@lucide/svelte/icons/users';
	import { createInfiniteQuery, createQuery, keepPreviousData } from '@tanstack/svelte-query';
	import { toast } from 'svelte-sonner';
	import {
		authKeys,
		authSettingsQuery,
		deleteUser,
		setUserBanned,
		usersQuery,
		type EndUser,
		type EndUserStatus
	} from './api';
	import { METHOD } from './labels';

	/** The people who sign in to this project's app. */
	let { projectId }: { projectId: string } = $props();

	const shell = useShell();
	const admin = $derived(shell.can('admin'));

	let term = $state('');
	let search = $state('');
	let status = $state<EndUserStatus | ''>('');
	// Search after a pause in typing, not on every key.
	$effect(() => {
		const value = term.trim();
		const timer = setTimeout(() => (search = value), 300);
		return () => clearTimeout(timer);
	});

	const settings = createQuery(() => authSettingsQuery(projectId));
	const users = createInfiniteQuery(() => ({
		...usersQuery(projectId, { search, status }),
		placeholderData: keepPreviousData
	}));
	const list = $derived(users.data?.pages.flatMap((page) => page.data) ?? []);
	const filtered = $derived(Boolean(search || status));
	const stats = $derived(settings.data?.users);

	const STATUS_LABEL: Record<EndUserStatus | '', () => string> = {
		'': m.enduser_filter_all,
		active: m.enduser_filter_active,
		banned: m.enduser_filter_banned
	};
	const display = (user: EndUser) => user.name ?? user.email;

	let target = $state<EndUser>();
	let banOpen = $state(false);
	let deleteOpen = $state(false);

	const refresh = () => queryClient.invalidateQueries({ queryKey: authKeys.all(projectId) });

	async function ban(user: EndUser) {
		await setUserBanned(user.id, true);
		void refresh();
		toast.success(m.enduser_banned_toast({ email: user.email }));
	}
	async function unban(user: EndUser) {
		try {
			await setUserBanned(user.id, false);
			void refresh();
			toast.success(m.enduser_unbanned_toast({ email: user.email }));
		} catch (error) {
			toast.error(describeError(error));
		}
	}
	async function erase(user: EndUser, typed: string) {
		await deleteUser(user.id, typed);
		void refresh();
		toast.success(m.enduser_deleted_toast({ email: user.email }));
	}
</script>

{#if stats && stats.total > 0}
	<dl class="mb-5 grid grid-cols-2 card sm:grid-cols-4">
		{#each [{ label: m.enduser_stat_total(), value: stats.total }, { label: m.enduser_stat_new(), value: stats.new_7d }, { label: m.enduser_stat_active(), value: stats.active_7d }, { label: m.enduser_stat_banned(), value: stats.banned }] as stat, index (stat.label)}
			<div
				class={cn(
					'flex flex-col-reverse gap-0.5 px-4 py-3',
					index % 2 === 1 && 'border-l border-line',
					index >= 2 && 'border-t border-line sm:border-t-0',
					index === 2 && 'sm:border-l'
				)}
			>
				<dt class="text-[13px] text-gray-11">{stat.label}</dt>
				<dd class="text-xl font-semibold tracking-tight tabular-nums">
					{formatNumber(stat.value)}
				</dd>
			</div>
		{/each}
	</dl>
{/if}

{#if users.isPending}
	<RowsSkeleton rows={6} columns={4} />
{:else if users.isError}
	<QueryError error={users.error} retry={() => users.refetch()} />
{:else if list.length === 0 && !filtered}
	<EmptyState title={m.enduser_empty()} icon={UsersIcon}>
		{#snippet action()}
			{#if settings.data}
				<CopyButton value={settings.data.login_url} label={m.enduser_copy_login()} />
			{/if}
		{/snippet}
	</EmptyState>
{:else}
	<div class="mb-3 flex flex-wrap items-center gap-2">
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
			value={status}
			onValueChange={(value) => (status = value as EndUserStatus | '')}
		>
			<Select.Trigger class="w-auto" aria-label={m.field_status()}>
				{STATUS_LABEL[status]()}
			</Select.Trigger>
			<Select.Content>
				{#each ['', 'active', 'banned'] as const as option (option)}
					<Select.Item value={option} label={STATUS_LABEL[option]()}>
						{STATUS_LABEL[option]()}
					</Select.Item>
				{/each}
			</Select.Content>
		</Select.Root>
	</div>

	{#if list.length === 0}
		<EmptyState title={m.enduser_empty_filtered()} />
	{:else}
		<div
			class={cn('overflow-hidden card transition-opacity', users.isPlaceholderData && 'opacity-60')}
		>
			<Table.Root>
				<Table.Header>
					<Table.Row class="hover:bg-transparent">
						<Table.Head>{m.enduser_col_user()}</Table.Head>
						<Table.Head class="hidden md:table-cell">{m.enduser_col_method()}</Table.Head>
						<Table.Head class="hidden text-right lg:table-cell">
							{m.enduser_col_projects()}
						</Table.Head>
						<Table.Head class="hidden text-right sm:table-cell">{m.enduser_col_seen()}</Table.Head>
						{#if admin}
							<Table.Head class="w-12"><span class="sr-only">{m.field_actions()}</span></Table.Head>
						{/if}
					</Table.Row>
				</Table.Header>
				<Table.Body>
					{#each list as user (user.id)}
						<Table.Row>
							<Table.Cell>
								<div class="flex min-w-0 items-center gap-3">
									<Monogram
										name={display(user)}
										seed={user.id}
										class={cn('size-8 text-[13px]', user.status === 'banned' && 'grayscale')}
									/>
									<div class="grid min-w-0 leading-tight">
										<span class="flex min-w-0 items-center gap-2">
											<span class="truncate font-medium">{display(user)}</span>
											{#if user.status === 'banned'}
												<span
													class="shrink-0 rounded-md bg-danger-subtle px-1.5 py-0.5 text-[11px] font-medium text-danger-text"
												>
													{m.enduser_status_banned()}
												</span>
											{/if}
										</span>
										{#if user.name}
											<span class="truncate text-sm text-gray-11">{user.email}</span>
										{/if}
									</div>
								</div>
							</Table.Cell>
							<Table.Cell class="hidden text-gray-11 md:table-cell">
								{user.methods.map((method) => METHOD[method]()).join(', ')}
							</Table.Cell>
							<Table.Cell class="hidden text-right text-gray-11 tabular-nums lg:table-cell">
								{formatNumber(user.projects)}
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
													aria-label="{m.field_actions()}: {user.email}"
												>
													<EllipsisIcon aria-hidden="true" />
												</Button>
											{/snippet}
										</DropdownMenu.Trigger>
										<DropdownMenu.Content align="end">
											{#if user.status === 'banned'}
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
												{m.enduser_delete()}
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
		{#if users.hasNextPage}
			<div class="mt-3 flex justify-center">
				<Button
					variant="outline"
					size="sm"
					disabled={users.isFetchingNextPage}
					onclick={() => users.fetchNextPage()}
				>
					{users.isFetchingNextPage ? m.state_loading() : m.action_load_more()}
				</Button>
			</div>
		{/if}
	{/if}
{/if}

{#if target}
	{@const user = target}
	<ConfirmDialog
		bind:open={banOpen}
		title={m.enduser_ban_title({ email: user.email })}
		description={m.enduser_ban_body()}
		confirmLabel={m.enduser_ban()}
		onConfirm={() => ban(user)}
	/>
	<TypeToConfirm
		bind:open={deleteOpen}
		title={m.enduser_delete_title({ email: user.email })}
		description={m.enduser_delete_body()}
		name={user.email}
		confirmLabel={m.enduser_delete()}
		onConfirm={(typed) => erase(user, typed)}
	/>
{/if}
