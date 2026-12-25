<script lang="ts">
	import Card from '#lib/components/common/Card.svelte';
	import { patient } from '#lib/patient.js';
	import { toastFailure } from '#lib/components/common/failure-toast.js';
	import { goto } from '$app/navigation';
	import { keys } from '#lib/api/keys.js';
	import { queryClient } from '#lib/api/query-client.js';
	import type { Invitation, Member, MeResponse, Role } from '#lib/api/types.js';
	import ActorLabel from '#lib/components/common/ActorLabel.svelte';
	import ConfirmDialog from '#lib/components/common/ConfirmDialog.svelte';
	import Monogram from '#lib/components/common/Monogram.svelte';
	import PageHeader from '#lib/components/common/PageHeader.svelte';
	import QueryError from '#lib/components/common/QueryError.svelte';
	import RelativeTime from '#lib/components/common/RelativeTime.svelte';
	import RowsSkeleton from '#lib/components/common/RowsSkeleton.svelte';
	import { consumeQueryFlag } from '#lib/components/common/useQueryFlag.svelte.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Table from '#lib/components/ui/table/index.js';
	import RoleSelect from '#lib/features/members/RoleSelect.svelte';
	import {
		changeRole,
		invitationsQuery,
		membersQuery,
		removeMember,
		revokeInvitation
	} from '#lib/features/members/api.js';
	import { assignableRoles, roleLabel } from '#lib/features/members/roles.js';
	import { useShell } from '#lib/features/shell/context.svelte.js';
	import { m } from '#lib/paraglide/messages.js';
	import { to } from '#lib/routes.js';
	import { createQuery } from '@tanstack/svelte-query';
	import { toast } from 'svelte-sonner';

	const shell = useShell();
	const ws = $derived(shell.workspace!);
	const isAdmin = $derived(shell.can('admin'));
	const members = createQuery(() => membersQuery(ws.id));
	const invitations = createQuery(() => ({ ...invitationsQuery(ws.id), enabled: isAdmin }));
	const roles = $derived(assignableRoles(shell.role));

	let inviting = $state(false);
	// The dialog loads on first use (or on hover/focus of its button) to keep this page light.
	const loadInvite = patient(() => import('#lib/features/members/InviteDialog.svelte'), true);
	let inviteWanted = $state(false);
	$effect(() => {
		if (inviting) inviteWanted = true;
	});
	consumeQueryFlag('invite', () => {
		if (isAdmin) inviting = true;
	});

	/** Optimistic: the select changes immediately; a toast offers undo; errors roll back. */
	async function setRole(member: Member, role: Role, undoable = true) {
		const queryKey = keys.members(ws.id);
		const previous = member.role;
		queryClient.setQueryData<Member[]>(queryKey, (list) =>
			list?.map((x) => (x.account_id === member.account_id ? { ...x, role } : x))
		);
		try {
			await changeRole(ws.id, member.account_id, role);
			if (member.account_id === shell.account.id) {
				// Our own permissions changed: refresh what the shell shows.
				void queryClient.invalidateQueries({ queryKey: keys.me });
			}
			if (undoable) {
				toast.success(m.members_role_changed({ name: member.name, role: roleLabel(role) }), {
					action: {
						label: m.action_undo(),
						onClick: () => void setRole({ ...member, role }, previous, false)
					}
				});
			}
		} catch (error) {
			queryClient.setQueryData<Member[]>(queryKey, (list) =>
				list?.map((x) => (x.account_id === member.account_id ? { ...x, role: previous } : x))
			);
			toastFailure(error);
		}
	}

	let removing = $state<Member | null>(null);
	let removeOpen = $state(false);
	const removingSelf = $derived(removing?.account_id === shell.account.id);

	async function remove() {
		const member = removing;
		if (!member) return;
		await removeMember(ws.id, member.account_id);
		if (member.account_id === shell.account.id) {
			queryClient.setQueryData<MeResponse>(keys.me, (me) =>
				me ? { ...me, workspaces: me.workspaces.filter((w) => w.id !== ws.id) } : me
			);
			await goto(to.home(), { replace: true });
			return;
		}
		queryClient.setQueryData<Member[]>(keys.members(ws.id), (list) =>
			list?.filter((x) => x.account_id !== member.account_id)
		);
		void queryClient.invalidateQueries({ queryKey: keys.summary(ws.id) });
		toast.success(m.members_removed({ name: member.name }));
	}

	let revoking = $state<Invitation | null>(null);
	let revokeOpen = $state(false);

	async function revoke() {
		const invitation = revoking;
		if (!invitation) return;
		await revokeInvitation(ws.id, invitation.id);
		queryClient.setQueryData<Invitation[]>(keys.invitations(ws.id), (list) =>
			list?.filter((x) => x.id !== invitation.id)
		);
		toast.success(m.members_invitation_revoked({ email: invitation.email }));
	}

	function canManage(member: Member): boolean {
		if (!isAdmin || member.account_id === shell.account.id) return false;
		return member.role !== 'owner' || shell.role === 'owner';
	}
</script>

<PageHeader title={m.nav_team()}>
	{#snippet actions()}
		{#if isAdmin}
			<Button
				onclick={() => (inviting = true)}
				onpointerenter={() => void loadInvite()}
				onfocus={() => void loadInvite()}
			>
				{m.members_invite()}
			</Button>
		{/if}
	{/snippet}
</PageHeader>

{#snippet memberRole(member: Member)}
	{#if canManage(member)}
		<RoleSelect
			value={member.role}
			{roles}
			label={m.members_role_for({ name: member.name })}
			onchange={(role) => setRole(member, role)}
		/>
	{:else}
		{roleLabel(member.role)}
	{/if}
{/snippet}

<div class="grid gap-6">
	<Card title={m.nav_members()} flush>
		{#if members.isPending}
			<div class="p-5"><RowsSkeleton rows={4} columns={4} /></div>
		{:else if members.isError}
			<div class="p-5"><QueryError error={members.error} retry={() => members.refetch()} /></div>
		{:else}
			<Table.Root>
				<Table.Header>
					<Table.Row class="hover:bg-transparent">
						<Table.Head>{m.field_name()}</Table.Head>
						<Table.Head class="hidden sm:table-cell">{m.field_role()}</Table.Head>
						<Table.Head class="hidden text-right sm:table-cell">{m.field_joined()}</Table.Head>
						<Table.Head class="sm:w-28">
							<span class="sr-only">{m.field_actions()}</span>
						</Table.Head>
					</Table.Row>
				</Table.Header>
				<Table.Body>
					{#each members.data ?? [] as member (member.account_id)}
						<Table.Row>
							<!-- On a phone it takes the room that the action leaves, and the role with it. -->
							<Table.Cell class="max-sm:w-full max-sm:max-w-0">
								<div class="flex min-w-0 items-center gap-3">
									<Monogram
										name={member.name}
										seed={member.account_id}
										class="size-8 text-[13px] max-[22.5rem]:hidden"
									/>
									<div class="grid min-w-0 leading-tight">
										<span class="truncate font-medium">
											{member.name}
											{#if member.account_id === shell.account.id}
												<span class="text-sm font-normal text-gray-11">({m.members_you()})</span>
											{/if}
										</span>
										<span class="truncate text-sm text-gray-11">{member.email}</span>
										<span class="pt-1 text-sm sm:hidden">{@render memberRole(member)}</span>
									</div>
								</div>
							</Table.Cell>
							<Table.Cell class="hidden sm:table-cell">{@render memberRole(member)}</Table.Cell>
							<Table.Cell class="hidden text-right text-gray-11 sm:table-cell">
								<RelativeTime iso={member.joined_at} />
							</Table.Cell>
							<Table.Cell class="text-right">
								{#if member.account_id === shell.account.id}
									<Button
										variant="ghost"
										size="sm"
										onclick={() => {
											removing = member;
											removeOpen = true;
										}}
									>
										{m.members_leave()}
									</Button>
								{:else if canManage(member)}
									<Button
										variant="ghost"
										size="sm"
										class="text-danger-text"
										onclick={() => {
											removing = member;
											removeOpen = true;
										}}
									>
										{m.action_remove()}
									</Button>
								{/if}
							</Table.Cell>
						</Table.Row>
					{/each}
				</Table.Body>
			</Table.Root>
		{/if}
	</Card>

	{#if isAdmin}
		<Card title={m.members_invitations()} flush>
			{#if invitations.isPending}
				<div class="p-5"><RowsSkeleton rows={2} columns={4} /></div>
			{:else if invitations.isError}
				<div class="p-5">
					<QueryError error={invitations.error} retry={() => invitations.refetch()} />
				</div>
			{:else if (invitations.data ?? []).length === 0}
				<p class="flex min-h-12 items-center px-5 py-2 text-sm text-gray-11">
					{m.members_invitations_empty()}
				</p>
			{:else}
				<Table.Root>
					<Table.Header>
						<Table.Row class="hover:bg-transparent">
							<Table.Head>{m.field_email()}</Table.Head>
							<Table.Head class="hidden sm:table-cell">{m.field_role()}</Table.Head>
							<Table.Head class="hidden md:table-cell">{m.members_invited_by()}</Table.Head>
							<Table.Head class="hidden text-right sm:table-cell">{m.field_expires()}</Table.Head>
							<Table.Head class="sm:w-28">
								<span class="sr-only">{m.field_actions()}</span>
							</Table.Head>
						</Table.Row>
					</Table.Header>
					<Table.Body>
						{#each invitations.data ?? [] as invitation (invitation.id)}
							<Table.Row>
								<Table.Cell class="max-sm:w-full max-sm:max-w-0">
									<div class="grid min-w-0 leading-tight">
										<span class="truncate font-medium">{invitation.email}</span>
										<span class="text-sm text-gray-11 sm:hidden">
											{roleLabel(invitation.role)}
										</span>
									</div>
								</Table.Cell>
								<Table.Cell class="hidden sm:table-cell">{roleLabel(invitation.role)}</Table.Cell>
								<Table.Cell class="hidden md:table-cell">
									<ActorLabel actor={invitation.invited_by} />
								</Table.Cell>
								<Table.Cell class="hidden text-right text-gray-11 sm:table-cell">
									<RelativeTime iso={invitation.expires_at} />
								</Table.Cell>
								<Table.Cell class="text-right">
									<Button
										variant="ghost"
										size="sm"
										class="text-danger-text"
										onclick={() => {
											revoking = invitation;
											revokeOpen = true;
										}}
									>
										{m.action_revoke()}
									</Button>
								</Table.Cell>
							</Table.Row>
						{/each}
					</Table.Body>
				</Table.Root>
			{/if}
		</Card>
	{/if}
</div>

{#if isAdmin}
	{#if inviteWanted}
		{#await loadInvite() then { default: InviteDialog }}
			<InviteDialog bind:open={inviting} workspaceId={ws.id} {roles} />
		{/await}
	{/if}
{/if}

<ConfirmDialog
	bind:open={removeOpen}
	title={removingSelf
		? m.members_leave_title({ workspace: ws.name })
		: m.members_remove_title({ name: removing?.name ?? '' })}
	description={removingSelf ? m.members_leave_body() : m.members_remove_body()}
	confirmLabel={removingSelf ? m.members_leave() : m.action_remove()}
	onConfirm={remove}
/>
<ConfirmDialog
	bind:open={revokeOpen}
	title={m.members_revoke_title({ email: revoking?.email ?? '' })}
	description={m.members_revoke_body()}
	confirmLabel={m.action_revoke()}
	onConfirm={revoke}
/>
