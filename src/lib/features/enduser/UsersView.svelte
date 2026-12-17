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
	import { formatNumber } from '#lib/i18n/format.js';
	import { m } from '#lib/paraglide/messages.js';
	import { cn } from '#lib/utils.js';
	import EllipsisIcon from '@lucide/svelte/icons/ellipsis';
	import SearchIcon from '@lucide/svelte/icons/search';
	import { createInfiniteQuery, createQuery, keepPreviousData } from '@tanstack/svelte-query';
	import { toast } from 'svelte-sonner';
	import { to } from '#lib/routes.js';
	import {
		attributesQuery,
		authKeys,
		projectAuthQuery,
		deleteUser,
		setUserBanned,
		usersQuery,
		type EndUser,
		type EndUserStatus
	} from './api';
	import BanDialog from './BanDialog.svelte';
	import { METHOD } from './labels';
	import ValueInput from './ValueInput.svelte';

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
		...usersQuery(projectId, { search, status, attribute: attribute?.name ?? '', value }),
		placeholderData: keepPreviousData
	}));
	const list = $derived(users.data?.pages.flatMap((page) => page.data) ?? []);
	const filtered = $derived(Boolean(search || status || (attribute && value)));
	const stats = $derived(settings.data?.users);

	const STATUS_LABEL: Record<EndUserStatus | '', () => string> = {
		'': m.enduser_filter_all,
		active: m.enduser_filter_active,
		banned: m.enduser_filter_banned
	};
	const display = (user: EndUser) => user.name ?? user.email;
	// A table inside a card: its first and last cells keep the card's padding.

	let target = $state<EndUser>();
	let banOpen = $state(false);
	let deleteOpen = $state(false);

	const refresh = () => queryClient.invalidateQueries({ queryKey: authKeys.all(projectId) });

	// A person belongs to the workspace, not to one project.
	const ref = (user: EndUser) => ({ workspaceId: shell.workspace?.id ?? '', userId: user.id });

	async function ban(user: EndUser, reason: string) {
		const { held } = await setUserBanned(ref(user), { banned: true, reason });
		void refresh();
		if (held) toast.info(m.enduser_held());
		else toast.success(m.enduser_banned_toast({ email: user.email }));
	}
	async function unban(user: EndUser) {
		try {
			const { held } = await setUserBanned(ref(user), { banned: false });
			void refresh();
			if (held) toast.info(m.enduser_held());
			else toast.success(m.enduser_unbanned_toast({ email: user.email }));
		} catch (error) {
			toastFailure(error);
		}
	}
	async function erase(user: EndUser, typed: string) {
		await deleteUser(ref(user), typed);
		void refresh();
		toast.success(m.enduser_deleted_toast({ email: user.email }));
	}
</script>

<!-- The people lead; how many came this week and how they sign in stand in the rail. -->
<div class="grid items-start gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(19rem,1fr)]">
	<Card
		title={m.enduser_tab_users()}
		count={stats && stats.total > 0 ? formatNumber(stats.total) : undefined}
		flush
		class="min-w-0"
	>
		{#if users.isPending}
			<div class="p-5"><RowsSkeleton rows={6} columns={4} /></div>
		{:else if users.isError && notOnServer(users.error)}
			<div class="p-5"><WaitingForBackend name={m.enduser_tab_users()} /></div>
		{:else if users.isError}
			<div class="p-5"><QueryError error={users.error} retry={() => users.refetch()} /></div>
		{:else if list.length === 0 && !filtered}
			<div class="px-5 py-2">
				<EmptyState icon="users-round" title={m.enduser_empty()}>
					{#snippet action()}
						{#if settings.data?.login_url}
							<CopyButton value={settings.data.login_url} label={m.enduser_copy_login()} />
						{/if}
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
					<Table.Root class={IN_CARD}>
						<Table.Header>
							<Table.Row class="hover:bg-transparent">
								<Table.Head>{m.enduser_col_user()}</Table.Head>
								<Table.Head class="hidden md:table-cell">{m.enduser_col_method()}</Table.Head>
								<Table.Head class="hidden text-right lg:table-cell">
									{m.enduser_col_projects()}
								</Table.Head>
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
												name={display(user)}
												seed={user.id}
												class={cn('size-8 text-[13px]', user.status === 'banned' && 'grayscale')}
											/>
											<div class="grid min-w-0 leading-tight">
												<span class="flex min-w-0 items-center gap-2">
													<a
														href={to.projectUser(shell.workspace?.slug ?? '', projectId, user.id)}
														class="truncate rounded font-medium underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
													>
														{display(user)}
													</a>
													{#if user.status === 'banned'}
														<span
															class="shrink-0 text-[13px] text-danger-text"
															data-tooltip={user.banned_reason ?? undefined}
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
					<div class="flex justify-center border-t border-line p-3">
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
	</Card>

	<div class="grid min-w-0 gap-6">
		{#if stats && stats.total > 0}
			<Card title={m.enduser_glance()}>
				<dl
					class="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1.5 text-[13px]"
					data-testid="users-week"
				>
					<dt class="text-gray-11">{m.enduser_stat_new()}</dt>
					<dd class="text-right tabular-nums">{formatNumber(stats.new_7d)}</dd>
					<dt class="text-gray-11">{m.enduser_stat_active()}</dt>
					<dd class="text-right tabular-nums">{formatNumber(stats.active_7d)}</dd>
					<dt class="text-gray-11">{m.enduser_stat_banned()}</dt>
					<dd class="text-right tabular-nums">{formatNumber(stats.banned)}</dd>
				</dl>
			</Card>
		{/if}
		{#if settings.data}
			{@const auth = settings.data}
			<Card title={m.enduser_tab_signin()} flush>
				{#snippet actions()}
					<a
						href={to.projectAuth(shell.workspace?.slug ?? '', projectId, 'sign-in')}
						class="rounded-sm text-[13px] text-gray-11 underline-offset-4 outline-none hover:text-foreground hover:underline focus-visible:ring-2 focus-visible:ring-ring"
					>
						{m.overview_next_open()}
					</a>
				{/snippet}
				<ul class="rows text-[13px]">
					{#if auth.login_url}
						<li class="row min-h-10 gap-1">
							<code class="min-w-0 flex-1 truncate font-mono text-xs">{auth.login_url}</code>
							<CopyButton
								value={auth.login_url}
								label={m.enduser_copy_login()}
								variant="ghost"
								size="icon-sm"
							/>
						</li>
					{/if}
					{#each ['google', 'email_code', 'password'] as const as method (method)}
						<li class="row min-h-10 gap-3">
							<span class="min-w-0 flex-1">{METHOD[method]()}</span>
							<span class={auth.methods[method] ? 'text-success-text' : 'text-gray-11'}>
								{auth.methods[method] ? m.state_on() : m.state_off()}
							</span>
						</li>
					{/each}
				</ul>
			</Card>
		{/if}
	</div>
</div>

{#if target}
	{@const user = target}
	<BanDialog bind:open={banOpen} email={user.email} onBan={(reason) => ban(user, reason)} />
	<TypeToConfirm
		bind:open={deleteOpen}
		title={m.enduser_delete_title({ email: user.email })}
		description={m.enduser_delete_body()}
		name={user.email}
		confirmLabel={m.enduser_delete()}
		onConfirm={(typed) => erase(user, typed)}
	/>
{/if}
