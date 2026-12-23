<script lang="ts">
	import { goto } from '$app/navigation';
	import { hasCode, notOnServer } from '#lib/api/errors.js';
	import { queryClient } from '#lib/api/query-client.js';
	import Card from '#lib/components/common/Card.svelte';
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
	import { m } from '#lib/paraglide/messages.js';
	import { to } from '#lib/routes.js';
	import ChevronLeftIcon from '@lucide/svelte/icons/chevron-left';
	import { createQuery } from '@tanstack/svelte-query';
	import { toast } from 'svelte-sonner';
	import { STATE_DOT, accountState, stateLabel } from './accounts';
	import BanDialog from './BanDialog.svelte';
	import { METHOD } from './labels';
	import {
		banPerson,
		deletePerson,
		peopleKeys,
		personQuery,
		unbanPerson,
		type PersonRef
	} from './people';

	/**
	 * One person of the workspace: their accounts in its projects, each opening that project's
	 * account page. What reaches every project at once sits last.
	 */
	let { workspaceId, personId }: { workspaceId: string; personId: string } = $props();

	const shell = useShell();
	const ws = $derived(shell.workspace?.slug ?? '');
	const admin = $derived(shell.can('admin'));
	const back = $derived(to.workspacePeople(ws));
	const ref = $derived<PersonRef>({ workspaceId, personId });

	const person = createQuery(() => personQuery(ref));
	const data = $derived(person.data);
	const name = $derived(data ? (data.name ?? data.email) : '');
	// Every account banned: the person is shut out of the whole workspace.
	const allBanned = $derived(
		Boolean(data && data.accounts.length > 0 && data.accounts.every((a) => a.status === 'banned'))
	);

	const refresh = () => queryClient.invalidateQueries({ queryKey: peopleKeys.all(workspaceId) });
	let banOpen = $state(false);
	let deleteOpen = $state(false);
	let busy = $state(false);

	async function ban(reason: string, until: string | null) {
		await banPerson(ref, { reason, until });
		void refresh();
		toast.success(m.enduser_banned_toast({ email: data?.email ?? '' }));
	}
	async function unban() {
		busy = true;
		try {
			await unbanPerson(ref);
			void refresh();
			toast.success(m.enduser_unbanned_toast({ email: data?.email ?? '' }));
		} catch (error) {
			toastFailure(error);
		} finally {
			busy = false;
		}
	}
	async function erase(typed: string) {
		await deletePerson(ref, typed);
		toast.success(m.enduser_deleted_toast({ email: data?.email ?? '' }));
		await goto(back, { replaceState: true });
		void refresh();
	}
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
		<Monogram {name} seed={data.id} class="size-14 shrink-0 text-xl" />
		<div class="grid min-w-0 flex-[1_1_14rem] gap-1">
			<h1 class="min-w-0 text-xl font-semibold wrap-anywhere">{name}</h1>
			<p class="flex flex-wrap gap-x-4 gap-y-0.5 text-sm text-gray-11">
				{#if data.name}<span class="wrap-anywhere">{data.email}</span>{/if}
				<span>
					{data.projects.length === 1
						? m.people_projects_one()
						: m.people_projects_many({ count: data.projects.length })}
				</span>
			</p>
		</div>
	</header>

	<div class="grid max-w-4xl gap-6">
		<Card title={m.people_accounts()} flush>
			<Table.Root class={IN_CARD}>
				<Table.Header>
					<Table.Row class="hover:bg-transparent">
						<Table.Head>{m.people_col_project()}</Table.Head>
						<Table.Head>{m.field_status()}</Table.Head>
						<Table.Head class="hidden md:table-cell">{m.enduser_col_method()}</Table.Head>
						<Table.Head class="hidden text-right sm:table-cell">{m.enduser_col_seen()}</Table.Head>
					</Table.Row>
				</Table.Header>
				<Table.Body>
					{#each data.accounts as account (account.project_id)}
						<Table.Row>
							<Table.Cell>
								<a
									href={to.projectUser(ws, account.project_id, account.id)}
									class="rounded font-medium underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
								>
									{account.project_name}
								</a>
							</Table.Cell>
							<Table.Cell>
								<span
									class="inline-flex items-center gap-2 whitespace-nowrap"
									data-testid="account-state"
								>
									<span class={['dot', STATE_DOT[accountState(account)]]} aria-hidden="true"></span>
									{stateLabel(account)}
								</span>
							</Table.Cell>
							<Table.Cell class="hidden text-gray-11 md:table-cell">
								{account.methods.map((method) => METHOD[method]()).join(', ')}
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

		{#if admin}
			<!-- These reach every project of the workspace at once. -->
			<Card title={m.acct_last_group()} danger>
				<div class="flex flex-wrap gap-2">
					{#if allBanned}
						<Button variant="outline" disabled={busy} onclick={unban}>
							{m.people_unban_all()}
						</Button>
					{:else}
						<Button variant="outline" onclick={() => (banOpen = true)}>{m.people_ban_all()}</Button>
					{/if}
					<Button variant="outline" class="text-danger-text" onclick={() => (deleteOpen = true)}>
						{m.people_delete()}
					</Button>
				</div>
			</Card>
		{/if}
	</div>

	<BanDialog bind:open={banOpen} email={data.email} body={m.people_ban_body()} onBan={ban} />
	<TypeToConfirm
		bind:open={deleteOpen}
		title={m.enduser_delete_title({ email: data.email })}
		description={m.people_delete_body()}
		name={data.email}
		confirmLabel={m.people_delete()}
		onConfirm={erase}
	/>
{/if}
