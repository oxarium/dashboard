<script lang="ts">
	import { page } from '$app/state';
	import Card from '#lib/components/common/Card.svelte';
	import ConfirmDialog from '#lib/components/common/ConfirmDialog.svelte';
	import PageHeader from '#lib/components/common/PageHeader.svelte';
	import QueryError from '#lib/components/common/QueryError.svelte';
	import RelativeTime from '#lib/components/common/RelativeTime.svelte';
	import RowsSkeleton from '#lib/components/common/RowsSkeleton.svelte';
	import StatePill from '#lib/components/common/StatePill.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import ReasonDialog from '#lib/features/admin/ReasonDialog.svelte';
	import {
		adminAccountQuery,
		disableAccount,
		enableAccount,
		signOutAccount
	} from '#lib/features/admin/api.js';
	import { roleLabel } from '#lib/features/members/roles.js';
	import { useShell } from '#lib/features/shell/context.svelte.js';
	import type { Role } from '#lib/api/types.js';
	import { m } from '#lib/paraglide/messages.js';
	import { to } from '#lib/routes.js';
	import { createQuery } from '@tanstack/svelte-query';
	import { toast } from 'svelte-sonner';

	const shell = useShell();
	const id = $derived(page.params.account ?? '');
	const query = createQuery(() => adminAccountQuery(id));
	const account = $derived(query.data);
	/** Yourself and other operators cannot be disabled (revoke the role first). */
	const protectedAccount = $derived(
		Boolean(account && (account.operator || account.id === shell.account.id))
	);

	let disabling = $state(false);
	let enabling = $state(false);
	let signingOut = $state(false);
</script>

<PageHeader
	title={account?.name ?? m.admin_users()}
	back={{ href: to.adminUsers(), label: m.admin_users() }}
>
	{#snippet badge()}
		{#if account?.disabled_at}
			<StatePill tone="broken">{m.admin_state_disabled()}</StatePill>
		{/if}
	{/snippet}
</PageHeader>

{#if query.isPending}
	<RowsSkeleton rows={6} columns={3} />
{:else if query.isError}
	<QueryError error={query.error} retry={() => query.refetch()} />
{:else if account}
	<div class="grid max-w-3xl gap-4">
		<Card title={m.admin_account_card()}>
			<dl class="grid grid-cols-[auto_1fr] gap-x-8 gap-y-2 text-sm">
				<dt class="text-gray-11">{m.field_email()}</dt>
				<dd class="wrap-anywhere">{account.email}</dd>
				<dt class="text-gray-11">{m.admin_two_step()}</dt>
				<dd>{account.mfa_enabled ? m.admin_on() : m.admin_off()}</dd>
				{#if account.operator}
					<dt class="text-gray-11">{m.field_role()}</dt>
					<dd>{m.admin_operator()}</dd>
				{/if}
				<dt class="text-gray-11">{m.admin_col_last_seen()}</dt>
				<dd>
					{#if account.last_seen_at}<RelativeTime iso={account.last_seen_at} />{:else}–{/if}
				</dd>
				<dt class="text-gray-11">{m.field_created()}</dt>
				<dd><RelativeTime iso={account.created_at} /></dd>
				{#if account.disabled_at}
					<dt class="text-gray-11">{m.admin_disabled_at()}</dt>
					<dd><RelativeTime iso={account.disabled_at} /></dd>
				{/if}
			</dl>
		</Card>

		<Card title={m.admin_col_workspaces()} flush>
			{#if account.workspaces_list.length === 0}
				<p class="p-4 text-sm text-gray-11">{m.admin_no_workspaces()}</p>
			{:else}
				<ul class="divide-y divide-line">
					{#each account.workspaces_list as ws (ws.id)}
						<li class="flex h-10 items-center justify-between gap-3 px-4 text-sm">
							<a href={to.adminWorkspace(ws.id)} class="truncate font-medium hover:underline">
								{ws.name}
							</a>
							<span class="text-gray-11">{roleLabel(ws.role as Role)}</span>
						</li>
					{/each}
				</ul>
			{/if}
		</Card>

		<Card title={m.admin_sessions_card()}>
			{#snippet actions()}
				<Button
					variant="outline"
					size="sm"
					disabled={account.sessions === 0}
					onclick={() => (signingOut = true)}
				>
					{m.admin_sign_out()}
				</Button>
			{/snippet}
			<p class="text-sm tabular-nums">{m.admin_sessions_live({ count: account.sessions })}</p>
		</Card>

		{#if !protectedAccount}
			<Card title={m.admin_danger_card()} danger>
				<div class="flex items-center justify-between gap-4 text-sm">
					<span>
						{account.disabled_at ? m.admin_account_enable_what() : m.admin_account_disable_what()}
					</span>
					{#if account.disabled_at}
						<Button variant="outline" size="sm" onclick={() => (enabling = true)}>
							{m.admin_enable()}
						</Button>
					{:else}
						<Button variant="destructive" size="sm" onclick={() => (disabling = true)}>
							{m.admin_disable()}
						</Button>
					{/if}
				</div>
			</Card>
		{/if}
	</div>

	<ReasonDialog
		bind:open={disabling}
		title={m.admin_account_disable_title({ name: account.name })}
		description={m.admin_account_disable_what()}
		name={account.email}
		confirmLabel={m.admin_disable()}
		onConfirm={async (reason) => {
			await disableAccount(account, reason);
			toast.success(m.admin_account_disabled({ name: account.name }));
		}}
	/>
	<ReasonDialog
		bind:open={enabling}
		title={m.admin_account_enable_title({ name: account.name })}
		description={m.admin_account_enable_what()}
		tone="default"
		confirmLabel={m.admin_enable()}
		onConfirm={async (reason) => {
			await enableAccount(account, reason);
			toast.success(m.admin_account_enabled({ name: account.name }));
		}}
	/>
	<ConfirmDialog
		bind:open={signingOut}
		title={m.admin_sign_out_title({ name: account.name })}
		confirmLabel={m.admin_sign_out()}
		onConfirm={async () => {
			await signOutAccount(account);
			toast.success(m.admin_signed_out({ name: account.name }));
		}}
	/>
{/if}
