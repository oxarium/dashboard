<script lang="ts">
	import { page } from '$app/state';
	import { describeError } from '#lib/api/errors.js';
	import Card from '#lib/components/common/Card.svelte';
	import EmptyState from '#lib/components/common/EmptyState.svelte';
	import PageHeader from '#lib/components/common/PageHeader.svelte';
	import QueryError from '#lib/components/common/QueryError.svelte';
	import RelativeTime from '#lib/components/common/RelativeTime.svelte';
	import RowsSkeleton from '#lib/components/common/RowsSkeleton.svelte';
	import StatePill from '#lib/components/common/StatePill.svelte';
	import TypeToConfirm from '#lib/components/common/TypeToConfirm.svelte';
	import type { Role } from '#lib/api/types.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Select from '#lib/components/ui/select/index.js';
	import ComputeTable from '#lib/features/admin/ComputeTable.svelte';
	import InvoicesTable from '#lib/features/admin/InvoicesTable.svelte';
	import PaymentsTable from '#lib/features/admin/PaymentsTable.svelte';
	import WorkspaceStatus from '#lib/features/admin/WorkspaceStatus.svelte';
	import {
		adminWorkspaceQuery,
		restoreAdminWorkspace,
		setWorkspaceCurrency,
		setWorkspacePlan,
		type Currency,
		type SettablePlan
	} from '#lib/features/admin/api.js';
	import { roleLabel } from '#lib/features/members/roles.js';
	import PlanPill from '#lib/features/platform/PlanPill.svelte';
	import { planName } from '#lib/features/platform/text.js';
	import { minorMoney, shortDate } from '#lib/i18n/format.js';
	import { m } from '#lib/paraglide/messages.js';
	import { to } from '#lib/routes.js';
	import { createQuery } from '@tanstack/svelte-query';
	import { toast } from 'svelte-sonner';

	const PLANS: SettablePlan[] = ['free', 'pro', 'team', 'enterprise'];
	const CURRENCIES: Currency[] = ['IDR', 'USD'];

	const id = $derived(page.params.workspace ?? '');
	const query = createQuery(() => adminWorkspaceQuery(id));
	const ws = $derived(query.data);

	let chosen = $state<SettablePlan>();
	// The plan the open dialog confirms; stays while the dialog closes.
	let target = $state<SettablePlan>();
	let changing = $state(false);
	let currency = $state<Currency>();
	let currencyTarget = $state<Currency>();
	let changingCurrency = $state(false);
	let restoring = $state(false);

	async function restore() {
		if (!ws) return;
		restoring = true;
		try {
			await restoreAdminWorkspace(ws);
			toast.success(m.workspace_restored({ name: ws.name }));
		} catch (error) {
			toast.error(describeError(error));
		} finally {
			restoring = false;
		}
	}

	// Without platform billing every workspace is on self_host and no plan can be set.
	const billing = $derived(ws ? ws.plan !== 'self_host' : false);
</script>

<PageHeader
	title={ws?.name ?? m.admin_workspaces()}
	back={{ href: to.adminWorkspaces(), label: m.admin_workspaces() }}
>
	{#snippet badge()}
		{#if ws}
			<WorkspaceStatus status={ws.status} />
		{/if}
	{/snippet}
</PageHeader>

{#if query.isPending}
	<RowsSkeleton rows={6} columns={3} />
{:else if query.isError}
	<QueryError error={query.error} retry={() => query.refetch()} />
{:else if ws}
	<div class="grid max-w-5xl gap-4">
		<Card title={m.admin_workspace_card()}>
			<dl class="grid grid-cols-[auto_1fr] gap-x-8 gap-y-2 text-sm">
				<dt class="text-gray-11">{m.field_slug()}</dt>
				<dd class="font-mono">{ws.slug}</dd>
				<dt class="text-gray-11">{m.admin_col_owner()}</dt>
				<dd>
					{#if ws.owner}
						<a href={to.adminUser(ws.owner.id)} class="hover:underline">{ws.owner.email}</a>
					{/if}
				</dd>
				<dt class="text-gray-11">{m.field_created()}</dt>
				<dd><RelativeTime iso={ws.created_at} /></dd>
				{#if ws.purge_at}
					<dt class="text-gray-11">{m.admin_ws_pending_deletion()}</dt>
					<dd class="flex flex-wrap items-center gap-3" data-testid="admin-purge-at">
						<span class="tabular-nums">
							{m.admin_ws_purge_at({ date: shortDate(ws.purge_at) })}
						</span>
						<Button size="sm" variant="outline" disabled={restoring} onclick={restore}>
							{m.workspace_restore_action()}
						</Button>
					</dd>
				{/if}
			</dl>
		</Card>

		<Card title={m.admin_col_plan()}>
			<dl class="grid grid-cols-[auto_1fr] gap-x-8 gap-y-2 text-sm">
				<dt class="text-gray-11">{m.admin_col_plan()}</dt>
				<dd class="flex items-center gap-2">
					<PlanPill plan={ws.plan} />
					{#if ws.pending_plan}
						<span class="text-gray-11">
							{m.admin_pending_plan({ plan: planName(ws.pending_plan) })}
						</span>
					{/if}
				</dd>
				{#if ws.period_end}
					<dt class="text-gray-11">{m.admin_col_period_end()}</dt>
					<dd class="tabular-nums">{shortDate(ws.period_end)}</dd>
				{/if}
				{#if ws.currency}
					<dt class="text-gray-11">{m.admin_col_currency()}</dt>
					<dd>{ws.currency}</dd>
				{/if}
				{#if ws.credit > 0}
					<dt class="text-gray-11">{m.admin_col_credit()}</dt>
					<dd class="tabular-nums">{minorMoney(ws.credit, ws.currency ?? 'IDR')}</dd>
				{/if}
			</dl>
			{#if billing}
				<div class="mt-4 flex flex-wrap items-center gap-2 border-t border-line pt-4">
					<Select.Root
						type="single"
						value={chosen ?? ''}
						onValueChange={(v) => (chosen = PLANS.find((p) => p === v))}
					>
						<Select.Trigger size="sm" aria-label={m.admin_new_plan()} class="min-w-36">
							{chosen ? planName(chosen) : m.admin_new_plan()}
						</Select.Trigger>
						<Select.Content>
							{#each PLANS.filter((p) => p !== ws.plan) as p (p)}
								<Select.Item value={p} label={planName(p)}>{planName(p)}</Select.Item>
							{/each}
						</Select.Content>
					</Select.Root>
					<Button
						size="sm"
						disabled={!chosen}
						onclick={() => {
							target = chosen;
							changing = true;
						}}
					>
						{m.admin_change_plan()}
					</Button>
				</div>
				<div class="mt-2 flex flex-wrap items-center gap-2">
					<Select.Root
						type="single"
						value={currency ?? ''}
						onValueChange={(v) => (currency = CURRENCIES.find((c) => c === v))}
					>
						<Select.Trigger size="sm" aria-label={m.admin_new_currency()} class="min-w-36">
							{currency ?? m.admin_new_currency()}
						</Select.Trigger>
						<Select.Content>
							{#each CURRENCIES.filter((c) => c !== ws.currency) as c (c)}
								<Select.Item value={c} label={c}>{c}</Select.Item>
							{/each}
						</Select.Content>
					</Select.Root>
					<Button
						size="sm"
						variant="outline"
						disabled={!currency}
						onclick={() => {
							currencyTarget = currency;
							changingCurrency = true;
						}}
					>
						{m.admin_change_currency()}
					</Button>
				</div>
			{/if}
		</Card>

		<Card title={m.nav_members()} flush>
			<ul class="divide-y divide-line">
				{#each ws.members_list as member (member.account_id)}
					<li class="flex h-10 items-center justify-between gap-3 px-4 text-sm">
						<a href={to.adminUser(member.account_id)} class="min-w-0 truncate hover:underline">
							<span class="font-medium">{member.name}</span>
							<span class="text-gray-11">{member.email}</span>
						</a>
						<span class="flex shrink-0 items-center gap-2">
							{#if member.disabled}
								<StatePill tone="broken">{m.admin_state_disabled()}</StatePill>
							{/if}
							<span class="text-gray-11">{roleLabel(member.role as Role)}</span>
						</span>
					</li>
				{/each}
			</ul>
		</Card>

		<Card title={m.nav_projects()} flush>
			{#if ws.projects_list.length === 0}
				<p class="p-4 text-sm text-gray-11">{m.admin_projects_empty()}</p>
			{:else}
				<ul class="divide-y divide-line">
					{#each ws.projects_list as project (project.id)}
						<li class="flex h-10 items-center justify-between gap-3 px-4 text-sm">
							<a href={to.adminProject(project.id)} class="truncate font-medium hover:underline">
								{project.name}
							</a>
							{#if project.suspended_at}
								<StatePill tone="broken">{m.admin_state_suspended()}</StatePill>
							{:else}
								<span class="font-mono text-xs text-gray-11">{project.ref}</span>
							{/if}
						</li>
					{/each}
				</ul>
			{/if}
		</Card>

		<Card title={m.nav_payments()} flush>
			{#if ws.payments.length === 0}
				<p class="p-4 text-sm text-gray-11">{m.admin_payments_empty()}</p>
			{:else}
				<div class="px-4"><PaymentsTable rows={ws.payments} workspace={false} /></div>
			{/if}
		</Card>

		<Card title={m.platform_invoices()} flush>
			{#if ws.invoices.length === 0}
				<p class="p-4 text-sm text-gray-11">{m.admin_invoices_empty()}</p>
			{:else}
				<div class="px-4"><InvoicesTable rows={ws.invoices} /></div>
			{/if}
		</Card>

		<Card title={m.admin_compute_card()} flush>
			{#if ws.compute.length === 0}
				<div class="p-4"><EmptyState icon="container" title={m.admin_compute_empty()} /></div>
			{:else}
				<div class="px-4"><ComputeTable rows={ws.compute} /></div>
			{/if}
		</Card>
	</div>

	{#if currencyTarget}
		{@const to_ = currencyTarget}
		<TypeToConfirm
			bind:open={changingCurrency}
			title={m.admin_change_currency_title({ name: ws.name, currency: to_ })}
			description={m.admin_change_currency_what()}
			name={ws.slug}
			confirmLabel={m.admin_change_currency()}
			onConfirm={async () => {
				const done = m.admin_currency_changed({ name: ws.name, currency: to_ });
				await setWorkspaceCurrency(ws, to_);
				currency = undefined;
				toast.success(done);
			}}
		/>
	{/if}
	{#if target}
		{@const plan = target}
		<TypeToConfirm
			bind:open={changing}
			title={m.admin_change_plan_title({ name: ws.name, plan: planName(plan) })}
			description={m.admin_change_plan_what()}
			name={ws.slug}
			confirmLabel={m.admin_change_plan()}
			onConfirm={async () => {
				const done = m.admin_plan_changed({ name: ws.name, plan: planName(plan) });
				await setWorkspacePlan(ws, plan);
				chosen = undefined;
				toast.success(done);
			}}
		/>
	{/if}
{/if}
