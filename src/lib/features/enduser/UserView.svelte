<script lang="ts">
	import Card from '#lib/components/common/Card.svelte';
	import { toastFailure } from '#lib/components/common/failure-toast.js';
	import WaitingForBackend from '#lib/components/common/WaitingForBackend.svelte';
	import { goto } from '$app/navigation';
	import { hasCode, notOnServer } from '#lib/api/errors.js';
	import { queryClient } from '#lib/api/query-client.js';
	import { IN_CARD } from '#lib/components/data/table-in-card.js';
	import ConfirmDialog from '#lib/components/common/ConfirmDialog.svelte';
	import EmptyState from '#lib/components/common/EmptyState.svelte';
	import FieldError from '#lib/components/common/FieldError.svelte';
	import FormError from '#lib/components/common/FormError.svelte';
	import { FormController } from '#lib/components/common/form.svelte.js';
	import Monogram from '#lib/components/common/Monogram.svelte';
	import QueryError from '#lib/components/common/QueryError.svelte';
	import RelativeTime from '#lib/components/common/RelativeTime.svelte';
	import TypeToConfirm from '#lib/components/common/TypeToConfirm.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Skeleton } from '#lib/components/ui/skeleton/index.js';
	import * as Table from '#lib/components/ui/table/index.js';
	import { useShell } from '#lib/features/shell/context.svelte.js';
	import { dayTime, shortDate } from '#lib/i18n/format.js';
	import { m } from '#lib/paraglide/messages.js';
	import { to } from '#lib/routes.js';
	import { cn } from '#lib/utils.js';
	import ChevronLeftIcon from '@lucide/svelte/icons/chevron-left';
	import ChevronRightIcon from '@lucide/svelte/icons/chevron-right';
	import DownloadIcon from '@lucide/svelte/icons/download';
	import UserAccess from '#lib/features/billing/UserAccess.svelte';
	import UserBalances from '#lib/features/ledger/UserBalances.svelte';
	import { createQuery } from '@tanstack/svelte-query';
	import { toast } from 'svelte-sonner';
	import {
		attributesQuery,
		authKeys,
		exportUser,
		setUserAttributes,
		userQuery,
		type AttributeValue
	} from './api';
	import {
		SET_BY,
		STATE_DOT,
		accountName,
		accountState,
		banAccount,
		deleteAccount,
		endSessions,
		eventText,
		sendPasswordLink,
		stateLabel,
		unbanAccount,
		wayLabel,
		type AccountDetail,
		type AccountSession,
		type WayIn
	} from './accounts';
	import BanDialog from './BanDialog.svelte';
	import { valueLabel, valueProblemText } from './labels';
	import ValueInput from './ValueInput.svelte';
	import { parseValue, valueText } from './values';

	/**
	 * One account of this project: its state, the ways in and who set them, what happened to it,
	 * its sessions and attributes. It answers "why can't they sign in?" before anything else.
	 */
	let { projectId, userId }: { projectId: string; userId: string } = $props();

	const shell = useShell();
	const ws = $derived(shell.workspace?.slug ?? '');
	const projectName = $derived(shell.project?.name ?? '');
	// Attributes are a developer's to set; banning, signing out and erasing are an admin's.
	const admin = $derived(shell.can('admin'));
	const mayEdit = $derived(shell.can('developer'));
	const back = $derived(to.projectAuth(ws, projectId));
	/** Read under the workspace (with this project's attributes); acted on in the project. */
	const ref = $derived({ workspaceId: shell.workspace?.id ?? '', userId, projectId });
	const account = $derived({ projectId, userId });

	const user = createQuery(() => userQuery(ref));
	const attributes = createQuery(() => attributesQuery(projectId));
	const data = $derived<AccountDetail | undefined>(user.data);
	const name = $derived(data ? accountName(data) : '');
	// An address tells two people of the same name apart: dialogs and toasts use it.
	const address = $derived(data ? (data.email ?? name) : '');

	// A server without the draft fields still lists the ways in, without who or when.
	const ways = $derived<WayIn[]>(
		data?.ways_in ??
			(data?.methods ?? []).map((kind) => ({
				kind,
				detail: null,
				set_by: 'person' as const,
				created_at: '',
				last_used_at: null
			}))
	);
	const hasPassword = $derived(ways.some((way) => way.kind === 'password'));

	// The form holds text; what was typed for one person must not leak to the next.
	let drafts = $state<Record<string, string>>({});
	let formEl = $state<HTMLFormElement | null>(null);
	const form = new FormController(() => formEl);
	const stored = (key: string) => valueText(data?.attributes[key]);
	const draft = (key: string) => drafts[key] ?? stored(key);
	const dirty = $derived(Object.keys(drafts).some((key) => drafts[key] !== stored(key)));

	async function save(event: SubmitEvent) {
		event.preventDefault();
		const errors: Record<string, string> = {};
		const changes: Record<string, AttributeValue> = {};
		for (const attribute of attributes.data ?? []) {
			if (draft(attribute.name) === stored(attribute.name)) continue;
			const parsed = parseValue(attribute, draft(attribute.name));
			if (parsed.ok) changes[attribute.name] = parsed.value;
			else errors[attribute.name] = valueProblemText(parsed.problem, attribute.validation);
		}
		if (!form.setFields(errors)) return;
		await form.run(async () => {
			queryClient.setQueryData(
				authKeys.user(projectId, userId),
				await setUserAttributes(ref, changes)
			);
			drafts = {};
			// A list filtered by attribute may now be different.
			void queryClient.invalidateQueries({ queryKey: [...authKeys.all(projectId), 'users'] });
			toast.success(m.enduser_user_saved());
		});
	}

	let banOpen = $state(false);
	let deleteOpen = $state(false);
	let signOutOpen = $state(false);
	let busy = $state(false);
	const refresh = () => queryClient.invalidateQueries({ queryKey: authKeys.all(projectId) });

	async function ban(reason: string, until: string | null) {
		const { held } = await banAccount(account, { reason, until });
		void refresh();
		if (held) toast.info(m.enduser_held());
		else toast.success(m.enduser_banned_toast({ email: address }));
	}
	/** One harmless action at a time: the button waits, a failure says why. */
	async function act(run: () => Promise<unknown>, done: () => void) {
		busy = true;
		try {
			await run();
			void refresh();
			done();
		} catch (error) {
			toastFailure(error);
		} finally {
			busy = false;
		}
	}
	const unban = () =>
		act(
			() => unbanAccount(account),
			() => toast.success(m.enduser_unbanned_toast({ email: address }))
		);
	const passwordLink = () =>
		act(
			() => sendPasswordLink(account),
			() => toast.success(m.acct_password_link_sent({ email: address }))
		);
	const device = (session: AccountSession) => `${session.browser} · ${session.os}`;
	const endOne = (session: AccountSession) =>
		act(
			() => endSessions(account, session.id),
			() => toast.success(m.acct_session_ended({ device: device(session) }))
		);
	async function signOut() {
		await endSessions(account);
		void refresh();
		toast.success(m.enduser_signed_out_toast({ email: address }));
	}
	async function erase(typed: string) {
		await deleteAccount(account, typed);
		toast.success(m.enduser_deleted_toast({ email: address }));
		await goto(back, { replaceState: true });
		void refresh();
	}

	// Everything stored about the person, as a file (UU PDP: the right to a copy).
	let exporting = $state(false);
	async function download() {
		if (!data) return;
		exporting = true;
		try {
			const text = JSON.stringify(await exportUser(ref), null, 2);
			const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
			const link = document.createElement('a');
			link.href = url;
			link.download = `user-${data.id}.json`;
			link.click();
			setTimeout(() => URL.revokeObjectURL(url), 1000);
			toast.success(m.enduser_exported_toast({ email: address }));
		} catch (error) {
			toastFailure(error);
		} finally {
			exporting = false;
		}
	}
	const sessionsText = (count: number) =>
		count === 0
			? m.enduser_sessions_none()
			: count === 1
				? m.enduser_sessions_one()
				: m.enduser_sessions_open({ count });
	const json = (value: Record<string, unknown>) => JSON.stringify(value, null, 2);
</script>

<svelte:head><title>{name || m.enduser_tab_users()}</title></svelte:head>

<a
	href={back}
	class="mb-4 inline-flex items-center gap-1 rounded text-sm text-gray-11 outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
>
	<ChevronLeftIcon class="size-4" aria-hidden="true" />
	{m.enduser_user_back()}
</a>

{#if user.isPending}
	<div class="flex items-center gap-4" aria-busy="true">
		<Skeleton class="size-14 rounded-full" />
		<div class="grid gap-2"><Skeleton class="h-6 w-48" /><Skeleton class="h-4 w-64" /></div>
	</div>
	<Skeleton class="mt-8 h-48 max-w-2xl" />
{:else if user.isError && hasCode(user.error, 'not_found')}
	<EmptyState title={m.enduser_user_missing()}>
		{#snippet action()}
			<Button href={back} variant="outline">{m.enduser_user_back()}</Button>
		{/snippet}
	</EmptyState>
{:else if user.isError}
	{#if notOnServer(user.error)}
		<WaitingForBackend name={m.enduser_tab_users()} />
	{:else}
		<QueryError error={user.error} retry={() => user.refetch()} />
	{/if}
{:else if data}
	{@const current = accountState(data)}
	<header class="mb-8 flex flex-wrap items-center gap-x-4 gap-y-4">
		<Monogram
			{name}
			seed={data.id}
			class={cn('size-14 shrink-0 text-xl', current === 'banned' && 'grayscale')}
		/>
		<div class="grid min-w-0 flex-[1_1_14rem] gap-1">
			<h1 class="min-w-0 text-xl font-semibold wrap-anywhere">{name}</h1>
			<p class="flex flex-wrap items-center gap-x-4 gap-y-0.5 text-sm text-gray-11">
				<span class="inline-flex items-center gap-2 text-foreground" data-testid="account-state">
					<span class={['dot', STATE_DOT[current]]} aria-hidden="true"></span>
					{stateLabel(data)}
				</span>
				{#if data.name && data.email}
					<span class="wrap-anywhere">{data.email}</span>
				{/if}
				<span>{m.acct_joined({ date: shortDate(data.joined_at ?? data.created_at) })}</span>
			</p>
			{#if current === 'banned' && data.banned_reason}
				<p class="text-sm wrap-anywhere text-danger-text">
					{m.enduser_banned_for({ reason: data.banned_reason })}
				</p>
			{/if}
			{#if data.person}
				<a
					href={to.workspacePerson(ws, data.person.id)}
					class="inline-flex w-fit items-center gap-0.5 rounded text-sm text-accent-text underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
				>
					{m.acct_person({ name: data.person.name ?? data.person.email })}
					<ChevronRightIcon class="size-4" aria-hidden="true" />
				</a>
			{/if}
		</div>
		{#if admin}
			<Button variant="outline" disabled={exporting} onclick={download}>
				<DownloadIcon aria-hidden="true" />
				{m.enduser_export()}
			</Button>
		{/if}
	</header>

	<!-- Tables need the width and stand on the left; what is edited or read beside them, right. -->
	<!-- One column below 1100 px: the columns dissolve and the last group stays last. -->
	<div class="grid items-start gap-6 min-[1100px]:grid-cols-[minmax(0,3fr)_minmax(20rem,2fr)]">
		<div class="grid min-w-0 gap-6 max-[1099px]:contents">
			<Card title={m.acct_ways()} flush>
				{#if ways.length === 0}
					<p class="flex min-h-11 items-center px-5 py-2.5 text-sm text-gray-11">
						{m.acct_ways_none()}
					</p>
				{:else}
					<Table.Root class={IN_CARD}>
						<Table.Header>
							<Table.Row class="hover:bg-transparent">
								<Table.Head>{m.acct_col_way()}</Table.Head>
								<Table.Head class="hidden sm:table-cell">{m.acct_col_set_by()}</Table.Head>
								<Table.Head class="hidden md:table-cell">{m.acct_col_added()}</Table.Head>
								<Table.Head class="text-right">{m.acct_col_used()}</Table.Head>
							</Table.Row>
						</Table.Header>
						<Table.Body>
							{#each ways as way (way.kind + (way.detail ?? ''))}
								<Table.Row>
									<Table.Cell>
										<div class="grid min-w-0 leading-tight">
											<span class="font-medium">{wayLabel(way.kind)}</span>
											{#if way.detail}
												<span class="truncate text-sm text-gray-11">{way.detail}</span>
											{/if}
										</div>
									</Table.Cell>
									<Table.Cell class="hidden text-gray-11 sm:table-cell">
										{data.ways_in ? SET_BY[way.set_by]() : '—'}
									</Table.Cell>
									<Table.Cell class="hidden text-gray-11 md:table-cell">
										{way.created_at ? shortDate(way.created_at) : '—'}
									</Table.Cell>
									<Table.Cell class="text-right text-gray-11">
										{#if way.last_used_at}
											<RelativeTime iso={way.last_used_at} />
										{:else}
											—
										{/if}
									</Table.Cell>
								</Table.Row>
							{/each}
						</Table.Body>
					</Table.Root>
				{/if}
			</Card>

			{#if data.events && data.events.length > 0}
				<Card title={m.acct_events()} flush>
					<Table.Root class={IN_CARD}>
						<Table.Header>
							<Table.Row class="hover:bg-transparent">
								<Table.Head class="w-32">{m.acct_col_when()}</Table.Head>
								<Table.Head>{m.acct_col_what()}</Table.Head>
								{#if admin}
									<Table.Head class="w-12">
										<span class="sr-only">{m.field_actions()}</span>
									</Table.Head>
								{/if}
							</Table.Row>
						</Table.Header>
						<Table.Body>
							{#each data.events as event (event.id)}
								<Table.Row data-testid="account-event">
									<Table.Cell class="text-gray-11 tabular-nums">{dayTime(event.at)}</Table.Cell>
									<Table.Cell class="whitespace-normal">{eventText(event)}</Table.Cell>
									{#if admin}
										<Table.Cell class="text-right">
											{#if event.kind === 'password_ended' && data.email && !hasPassword}
												<Button variant="outline" size="sm" disabled={busy} onclick={passwordLink}>
													{m.acct_password_link()}
												</Button>
											{/if}
										</Table.Cell>
									{/if}
								</Table.Row>
							{/each}
						</Table.Body>
					</Table.Root>
				</Card>
			{/if}

			<Card title={m.enduser_sessions()} flush>
				{#snippet actions()}
					{#if admin && data.sessions > 0}
						<Button variant="outline" size="sm" onclick={() => (signOutOpen = true)}>
							{m.enduser_sign_out()}
						</Button>
					{/if}
				{/snippet}
				{#if !data.session_list}
					<p class="flex min-h-11 items-center px-5 py-2.5 text-sm">
						{sessionsText(data.sessions)}
					</p>
				{:else if data.session_list.length === 0}
					<p class="flex min-h-11 items-center px-5 py-2.5 text-sm text-gray-11">
						{m.acct_sessions_none()}
					</p>
				{:else}
					<Table.Root class={IN_CARD}>
						<Table.Header>
							<Table.Row class="hover:bg-transparent">
								<Table.Head>{m.acct_col_device()}</Table.Head>
								<Table.Head class="hidden sm:table-cell">{m.acct_col_signed_in()}</Table.Head>
								<Table.Head class="text-right">{m.acct_col_active()}</Table.Head>
								{#if admin}
									<Table.Head class="w-28">
										<span class="sr-only">{m.field_actions()}</span>
									</Table.Head>
								{/if}
							</Table.Row>
						</Table.Header>
						<Table.Body>
							{#each data.session_list as session (session.id)}
								<Table.Row>
									<Table.Cell class="font-medium">{device(session)}</Table.Cell>
									<Table.Cell class="hidden text-gray-11 sm:table-cell">
										{shortDate(session.created_at)}
									</Table.Cell>
									<Table.Cell class="text-right text-gray-11">
										<RelativeTime iso={session.last_active_at} />
									</Table.Cell>
									{#if admin}
										<Table.Cell class="text-right">
											<Button
												variant="outline"
												size="sm"
												disabled={busy}
												aria-label={m.acct_session_end_named({ device: device(session) })}
												onclick={() => endOne(session)}
											>
												{m.acct_session_end()}
											</Button>
										</Table.Cell>
									{/if}
								</Table.Row>
							{/each}
						</Table.Body>
					</Table.Root>
				{/if}
			</Card>
			{#if admin}
				<!-- What cannot be taken back, last: in this project only. -->
				<Card title={m.acct_last_group()} danger class="min-w-0 max-[1099px]:order-last">
					<div class="flex flex-wrap gap-2">
						{#if current === 'banned'}
							<Button variant="outline" disabled={busy} onclick={unban}>{m.enduser_unban()}</Button>
						{:else}
							<Button variant="outline" onclick={() => (banOpen = true)}>{m.enduser_ban()}</Button>
						{/if}
						<Button variant="outline" class="text-danger-text" onclick={() => (deleteOpen = true)}>
							{m.acct_delete()}
						</Button>
					</div>
				</Card>
			{/if}
		</div>

		<div class="grid min-w-0 gap-6 max-[1099px]:contents">
			<Card title={m.enduser_tab_attributes()} flush>
				{#if attributes.isPending}
					<div class="grid gap-3 p-5" aria-busy="true">
						<Skeleton class="h-8" /><Skeleton class="h-8" />
					</div>
				{:else if attributes.isError}
					<div class="p-5">
						{#if notOnServer(attributes.error)}
							<WaitingForBackend name={m.enduser_tab_attributes()} />
						{:else}
							<QueryError error={attributes.error} retry={() => attributes.refetch()} />
						{/if}
					</div>
				{:else if attributes.data.length === 0}
					<div class="flex min-h-11 flex-wrap items-center gap-3 px-5 py-2.5 text-sm text-gray-11">
						<span class="flex-1">{m.enduser_user_no_attributes()}</span>
						{#if mayEdit}
							<Button
								href={to.projectAuth(ws, projectId, 'attributes')}
								variant="outline"
								size="sm"
							>
								{m.enduser_user_define()}
							</Button>
						{/if}
					</div>
				{:else}
					<form bind:this={formEl} onsubmit={save} novalidate>
						{#if form.error}
							<div class="px-5 pt-4">
								<FormError message={form.error} calm={form.calm} />
							</div>
						{/if}
						{#each attributes.data as attribute (attribute.id)}
							{@const id = `user-attribute-${attribute.name}`}
							{@const error = form.fields[attribute.name]}
							<!-- The input enforces the rules; a broken one is said on the field. -->
							<div class="grid gap-1.5 border-t border-line px-5 py-3 first:border-t-0">
								<label for={id} class="font-mono text-[13px] font-medium">{attribute.name}</label>
								{#if mayEdit}
									<div class="grid gap-1.5">
										<ValueInput
											{id}
											{attribute}
											disabled={form.pending}
											aria-invalid={error ? true : undefined}
											aria-describedby={error ? `${id}-error` : undefined}
											onchange={() => form.clear(attribute.name)}
											bind:value={
												() => draft(attribute.name), (next) => (drafts[attribute.name] = next)
											}
										/>
										<FieldError id="{id}-error" message={error} />
									</div>
								{:else}
									<p {id} class="text-sm wrap-anywhere">
										{valueLabel(data.attributes[attribute.name]) || '—'}
									</p>
								{/if}
							</div>
						{/each}
						{#if mayEdit}
							<div class="flex border-t border-line px-5 py-3">
								<Button type="submit" disabled={!dirty || form.pending}>
									{form.pending ? m.state_saving() : m.action_save()}
								</Button>
							</div>
						{/if}
					</form>
				{/if}
			</Card>
			{#if shell.has('billing')}
				<UserAccess {projectId} {userId} email={address} />
			{/if}
			{#if shell.has('ledger') && shell.can('developer')}
				<UserBalances {projectId} {userId} email={address} />
			{/if}
			{#if data.user_metadata || data.app_metadata}
				<Card title={m.acct_metadata()} flush>
					{#each [{ title: m.acct_metadata_user(), value: data.user_metadata }, { title: m.acct_metadata_app(), value: data.app_metadata }] as block (block.title)}
						{#if block.value}
							<section class="grid gap-2 border-t border-line px-5 py-4 first:border-t-0">
								<h3 class="text-[13px] font-medium text-gray-11">{block.title}</h3>
								{#if Object.keys(block.value).length === 0}
									<p class="text-sm text-gray-11">{m.acct_metadata_empty()}</p>
								{:else}
									<pre
										class="overflow-x-auto font-mono text-xs leading-5 whitespace-pre-wrap">{json(
											block.value
										)}</pre>
								{/if}
							</section>
						{/if}
					{/each}
				</Card>
			{/if}
		</div>
	</div>

	<BanDialog
		bind:open={banOpen}
		email={address}
		body={m.acct_ban_body({ project: projectName })}
		onBan={ban}
	/>
	<ConfirmDialog
		bind:open={signOutOpen}
		tone="default"
		title={m.enduser_sign_out_title({ email: address })}
		description={m.enduser_sign_out_body()}
		confirmLabel={m.enduser_sign_out()}
		onConfirm={signOut}
	/>
	<TypeToConfirm
		bind:open={deleteOpen}
		title={m.enduser_delete_title({ email: address })}
		description={m.acct_delete_body({ project: projectName })}
		name={data.email ?? data.id}
		confirmLabel={m.acct_delete()}
		onConfirm={erase}
	/>
{/if}
