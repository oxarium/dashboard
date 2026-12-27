<script lang="ts">
	import { goto } from '$app/navigation';
	import { hasCode, notOnServer } from '#lib/api/errors.js';
	import { queryClient } from '#lib/api/query-client.js';
	import Card from '#lib/components/common/Card.svelte';
	import ConfirmDialog from '#lib/components/common/ConfirmDialog.svelte';
	import EmptyState from '#lib/components/common/EmptyState.svelte';
	import { toastFailure } from '#lib/components/common/failure-toast.js';
	import Monogram from '#lib/components/common/Monogram.svelte';
	import QueryError from '#lib/components/common/QueryError.svelte';
	import RelativeTime from '#lib/components/common/RelativeTime.svelte';
	import TypeToConfirm from '#lib/components/common/TypeToConfirm.svelte';
	import WaitingForBackend from '#lib/components/common/WaitingForBackend.svelte';
	import { IN_CARD } from '#lib/components/data/table-in-card.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Skeleton } from '#lib/components/ui/skeleton/index.js';
	import * as Table from '#lib/components/ui/table/index.js';
	import { useShell } from '#lib/features/shell/context.svelte.js';
	import { shortDate } from '#lib/i18n/format.js';
	import { m } from '#lib/paraglide/messages.js';
	import { to } from '#lib/routes.js';
	import { cn } from '#lib/utils.js';
	import ChevronLeftIcon from '@lucide/svelte/icons/chevron-left';
	import DownloadIcon from '@lucide/svelte/icons/download';
	import { createQuery } from '@tanstack/svelte-query';
	import { toast } from 'svelte-sonner';
	import { workspaceAttributesQuery, type AttributeValue } from './api';
	import { STATE_DOT, setByLabel, stateLabel, wayLabel, type AccountSession } from './accounts';
	import AttributesCard from './AttributesCard.svelte';
	import BanDialog from './BanDialog.svelte';
	import HistoryCard from './HistoryCard.svelte';
	import SecondStepCard from './SecondStepCard.svelte';
	import SecondStepReset from './SecondStepReset.svelte';
	import {
		banPerson,
		deletePerson,
		exportPerson,
		peopleKeys,
		personQuery,
		resetPersonStep,
		setPersonAttributes,
		signOutPerson,
		unbanPerson,
		type PersonRef
	} from './people';

	/**
	 * One person of the workspace: their accounts in its projects, and what is theirs in the
	 * workspace itself (ways in, sessions of its sign-in pages, shared attributes). What reaches
	 * every project at once sits last.
	 */
	let { workspaceId, personId }: { workspaceId: string; personId: string } = $props();

	const shell = useShell();
	const ws = $derived(shell.workspace?.slug ?? '');
	const admin = $derived(shell.can('admin'));
	const mayEdit = $derived(shell.can('developer'));
	const back = $derived(to.workspacePeople(ws));
	const ref = $derived<PersonRef>({ workspaceId, personId });

	const person = createQuery(() => personQuery(ref));
	const attributes = createQuery(() => workspaceAttributesQuery(workspaceId));
	const data = $derived(person.data);
	const name = $derived(data ? (data.name ?? data.email) : '');
	const email = $derived(data?.email ?? '');

	const refresh = () => queryClient.invalidateQueries({ queryKey: peopleKeys.all(workspaceId) });
	let banOpen = $state(false);
	let deleteOpen = $state(false);
	let signOutOpen = $state(false);
	let busy = $state(false);

	async function ban(reason: string, until: string | null) {
		const { held } = await banPerson(ref, { reason, until });
		void refresh();
		if (held) toast.info(m.enduser_held());
		else toast.success(m.enduser_banned_toast({ email }));
	}
	async function unban() {
		busy = true;
		try {
			const { held } = await unbanPerson(ref);
			void refresh();
			if (held) toast.info(m.enduser_held());
			else toast.success(m.enduser_unbanned_toast({ email }));
		} catch (error) {
			toastFailure(error);
		} finally {
			busy = false;
		}
	}
	async function signOut() {
		await signOutPerson(ref);
		void refresh();
		toast.success(m.enduser_signed_out_toast({ email }));
	}
	async function resetStep(keepPassword: boolean) {
		const done = await resetPersonStep(ref, keepPassword);
		void refresh();
		return done;
	}
	async function saveAttributes(changes: Record<string, AttributeValue>) {
		queryClient.setQueryData(peopleKeys.one(ref), await setPersonAttributes(ref, changes));
	}
	async function erase(typed: string) {
		await deletePerson(ref, typed);
		toast.success(m.enduser_deleted_toast({ email }));
		await goto(back, { replaceState: true });
		void refresh();
	}

	// Everything stored about the person, as a file (UU PDP: the right to a copy).
	let exporting = $state(false);
	async function download() {
		if (!data) return;
		exporting = true;
		try {
			const text = JSON.stringify(await exportPerson(ref), null, 2);
			const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
			const link = document.createElement('a');
			link.href = url;
			link.download = `person-${data.id}.json`;
			link.click();
			setTimeout(() => URL.revokeObjectURL(url), 1000);
			toast.success(m.enduser_exported_toast({ email }));
		} catch (error) {
			toastFailure(error);
		} finally {
			exporting = false;
		}
	}
	const device = (session: AccountSession) =>
		[session.browser, session.os].filter(Boolean).join(' · ') || m.acct_device_unknown();
</script>

<svelte:head><title>{name || m.enduser_tab_users()}</title></svelte:head>

<a
	href={back}
	class="mb-4 inline-flex items-center gap-1 rounded text-sm text-gray-11 outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
>
	<ChevronLeftIcon class="size-4" aria-hidden="true" />
	{m.enduser_user_back()}
</a>

{#if person.isPending}
	<div class="flex items-center gap-4" aria-busy="true">
		<Skeleton class="size-14 rounded-full" />
		<div class="grid gap-2"><Skeleton class="h-6 w-48" /><Skeleton class="h-4 w-64" /></div>
	</div>
{:else if person.isError && hasCode(person.error, 'not_found')}
	<EmptyState title={m.enduser_user_missing()}>
		{#snippet action()}
			<Button href={back} variant="outline">{m.enduser_user_back()}</Button>
		{/snippet}
	</EmptyState>
{:else if person.isError}
	{#if notOnServer(person.error)}
		<WaitingForBackend name={m.enduser_tab_users()} />
	{:else}
		<QueryError error={person.error} retry={() => person.refetch()} />
	{/if}
{:else if data}
	<header class="mb-8 flex flex-wrap items-center gap-4">
		<Monogram
			{name}
			seed={data.id}
			class={cn('size-14 shrink-0 text-xl', data.status === 'banned' && 'grayscale')}
		/>
		<div class="grid min-w-0 flex-[1_1_14rem] gap-1">
			<h1 class="min-w-0 text-xl font-semibold wrap-anywhere">{name}</h1>
			<p class="flex flex-wrap items-center gap-x-4 gap-y-0.5 text-sm text-gray-11">
				{#if data.status === 'banned'}
					<span class="inline-flex items-center gap-2 text-foreground" data-testid="person-state">
						<span class={['dot', STATE_DOT.banned]} aria-hidden="true"></span>
						{stateLabel(data)}
					</span>
				{/if}
				{#if data.name}<span class="wrap-anywhere">{data.email}</span>{/if}
				<span>
					{data.accounts.length === 1
						? m.people_accounts_one()
						: m.people_accounts_many({ count: data.accounts.length })}
				</span>
			</p>
			{#if data.ban?.reason}
				<p class="text-sm wrap-anywhere text-danger-text">
					{m.enduser_banned_for({ reason: data.ban.reason })}
				</p>
			{/if}
		</div>
		{#if admin}
			<Button variant="outline" disabled={exporting} onclick={download}>
				<DownloadIcon aria-hidden="true" />
				{m.enduser_export()}
			</Button>
		{/if}
	</header>

	<!-- One column below 1100 px: the columns dissolve and the last group stays last. -->
	<div class="grid items-start gap-6 min-[1100px]:grid-cols-[minmax(0,3fr)_minmax(20rem,2fr)]">
		<div class="grid min-w-0 gap-6 max-[1099px]:contents">
			<Card title={m.people_accounts()} flush>
				<Table.Root class={IN_CARD}>
					<Table.Header>
						<Table.Row class="hover:bg-transparent">
							<Table.Head>{m.people_col_project()}</Table.Head>
							<Table.Head>{m.field_status()}</Table.Head>
							<Table.Head class="hidden md:table-cell">{m.enduser_col_method()}</Table.Head>
							<Table.Head class="hidden text-right sm:table-cell">
								{m.enduser_col_seen()}
							</Table.Head>
						</Table.Row>
					</Table.Header>
					<Table.Body>
						{#each data.accounts as account (account.project.id)}
							<Table.Row>
								<Table.Cell>
									<a
										href={to.projectUser(ws, account.project.id, account.id)}
										class="rounded font-medium underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
									>
										{account.project.name}
									</a>
								</Table.Cell>
								<Table.Cell>
									<span
										class="inline-flex items-center gap-2 whitespace-nowrap"
										data-testid="account-state"
									>
										<span class={['dot', STATE_DOT[account.status]]} aria-hidden="true"></span>
										{stateLabel(account)}
									</span>
								</Table.Cell>
								<Table.Cell class="hidden text-gray-11 md:table-cell">
									{account.methods.map(wayLabel).join(', ')}
								</Table.Cell>
								<Table.Cell class="hidden text-right text-gray-11 sm:table-cell">
									{#if account.last_seen_at}
										<RelativeTime iso={account.last_seen_at} />
									{:else}
										{m.enduser_never_seen()}
									{/if}
								</Table.Cell>
							</Table.Row>
						{/each}
					</Table.Body>
				</Table.Root>
			</Card>

			<Card title={m.acct_ways()} flush>
				{#if data.ways_in.length === 0}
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
							{#each data.ways_in as way (way.id)}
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
										{setByLabel(way.set_by)}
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

			{#if data.factors.length > 0}
				<SecondStepCard factors={data.factors} events={data.events} />
			{/if}

			{#if data.events.length > 0}<HistoryCard events={data.events} />{/if}

			{#if admin}
				<!-- These reach every project of the workspace at once, and the ones they join later. -->
				<Card title={m.acct_last_group()} danger class="min-w-0 max-[1099px]:order-last">
					<div class="flex flex-wrap gap-2">
						{#if data.status === 'banned'}
							<Button variant="outline" disabled={busy} onclick={unban}>
								{m.people_unban_all()}
							</Button>
						{:else}
							<Button variant="outline" onclick={() => (banOpen = true)}>
								{m.people_ban_all()}
							</Button>
						{/if}
						{#if data.factors.length > 0 || data.ways_in.some((way) => way.kind === 'passkey')}
							<SecondStepReset
								{email}
								hasPassword={data.ways_in.some((way) => way.kind === 'password')}
								recoverable={data.recoverable}
								reset={resetStep}
							/>
						{/if}
						<Button variant="outline" class="text-danger-text" onclick={() => (deleteOpen = true)}>
							{m.people_delete()}
						</Button>
					</div>
				</Card>
			{/if}
		</div>

		<div class="grid min-w-0 gap-6 max-[1099px]:contents">
			<AttributesCard
				title={m.people_shared_attributes()}
				definitions={attributes}
				values={data.attributes as Record<string, AttributeValue>}
				{mayEdit}
				defineHref={to.workspaceAuth(ws)}
				onsave={saveAttributes}
			/>

			<Card title={m.enduser_sessions()} flush>
				{#snippet actions()}
					{#if admin && data.sessions.length > 0}
						<Button variant="outline" size="sm" onclick={() => (signOutOpen = true)}>
							{m.enduser_sign_out()}
						</Button>
					{/if}
				{/snippet}
				{#if data.sessions.length === 0}
					<p class="flex min-h-11 items-center px-5 py-2.5 text-sm text-gray-11">
						{m.acct_sessions_none()}
					</p>
				{:else}
					<Table.Root class={IN_CARD}>
						<Table.Header>
							<Table.Row class="hover:bg-transparent">
								<Table.Head>{m.acct_col_device()}</Table.Head>
								<Table.Head class="text-right">{m.acct_col_active()}</Table.Head>
							</Table.Row>
						</Table.Header>
						<Table.Body>
							{#each data.sessions as session (session.id)}
								<Table.Row>
									<Table.Cell class="font-medium">{device(session)}</Table.Cell>
									<Table.Cell class="text-right text-gray-11">
										<RelativeTime iso={session.last_active_at} />
									</Table.Cell>
								</Table.Row>
							{/each}
						</Table.Body>
					</Table.Root>
				{/if}
			</Card>
		</div>
	</div>

	<BanDialog bind:open={banOpen} email={data.email} body={m.people_ban_body()} onBan={ban} />
	<ConfirmDialog
		bind:open={signOutOpen}
		tone="default"
		title={m.enduser_sign_out_title({ email })}
		description={m.enduser_sign_out_body()}
		confirmLabel={m.enduser_sign_out()}
		onConfirm={signOut}
	/>
	<TypeToConfirm
		bind:open={deleteOpen}
		title={m.enduser_delete_title({ email })}
		description={m.people_delete_body()}
		name={data.email}
		confirmLabel={m.people_delete()}
		onConfirm={erase}
	/>
{/if}
