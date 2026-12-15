<script lang="ts">
	import { keys } from '#lib/api/keys.js';
	import { queryClient } from '#lib/api/query-client.js';
	import type { Workspace } from '#lib/api/types.js';
	import Card from '#lib/components/common/Card.svelte';
	import PageHeader from '#lib/components/common/PageHeader.svelte';
	import QueryError from '#lib/components/common/QueryError.svelte';
	import RowsSkeleton from '#lib/components/common/RowsSkeleton.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import ManualPay from '#lib/features/platform/ManualPay.svelte';
	import { planCheckout, planQuery, type PlatformCheckout } from '#lib/features/platform/api.js';
	import { planName, priceText } from '#lib/features/platform/text.js';
	import { dateTime, minorMoney } from '#lib/i18n/format.js';
	import { m } from '#lib/paraglide/messages.js';
	import { to } from '#lib/routes.js';
	import { createQuery } from '@tanstack/svelte-query';

	/**
	 * A workspace made on a paid plan, before its first payment: what is due and the way to pay
	 * it (a bank transfer checked by hand is drawn here; a provider's page is a link). Nothing
	 * else of the workspace exists until then. The page asks again while it is open, so it turns
	 * into the workspace once the payment is in.
	 */
	let { workspace }: { workspace: Workspace } = $props();

	const UNPAID_HOURS = 72;
	const plan = createQuery(() => ({ ...planQuery(workspace.id), refetchInterval: 5_000 }));
	const due = $derived(plan.data?.due);
	const until = $derived(
		new Date(Date.parse(workspace.created_at) + UNPAID_HOURS * 3_600_000).toISOString()
	);
	// Paid: the list of workspaces says so next, and this page gives way to the workspace.
	$effect(() => {
		if (plan.data && plan.data.status !== 'pending_payment')
			void queryClient.invalidateQueries({ queryKey: keys.me });
	});

	// What is being paid for: the plan that is due. The plan in force is still Free until then.
	const duePlan = $derived(
		plan.data?.choices?.find((choice) => choice.plan === due?.plan) ?? plan.data?.plan
	);
	const checkout = $derived((due?.checkout ?? null) as PlatformCheckout | null);
	const expired = $derived(!checkout || Date.parse(checkout.expires_at) <= Date.now());
	let opening = $state(false);
	/** The last checkout ran out: ask for a new one; a provider's page is gone to at once. */
	async function renew() {
		opening = true;
		try {
			const next = await planCheckout(workspace.id);
			if (next.manual) await plan.refetch();
			else window.location.assign(next.checkout_url);
		} finally {
			opening = false;
		}
	}
</script>

<PageHeader title={workspace.name} back={{ href: to.workspaces(), label: m.switcher_workspaces() }}>
	{#snippet badge()}
		<span class="flex items-center gap-1.5 text-sm font-medium text-warning-text">
			<span class="dot text-amber" aria-hidden="true"></span>
			{m.workspace_waiting_payment()}
		</span>
	{/snippet}
</PageHeader>

{#if plan.isPending}
	<RowsSkeleton rows={3} />
{:else if plan.isError}
	<QueryError error={plan.error} retry={() => plan.refetch()} />
{:else if due && plan.data && duePlan}
	<div class="grid max-w-xl gap-4">
		<Card title={m.workspace_pay_title()}>
			<dl class="grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 text-sm">
				<dt class="text-gray-11">{m.workspace_pay_plan()}</dt>
				<dd data-testid="pay-plan">
					{planName(duePlan.plan)} · {priceText(duePlan, due.currency)}
				</dd>
				{#if !checkout?.manual}
					<dt class="text-gray-11">{m.workspace_pay_amount()}</dt>
					<dd class="font-semibold" data-testid="pay-amount">
						{minorMoney(due.amount, due.currency)}
					</dd>
					<dt class="text-gray-11">{m.workspace_pay_until()}</dt>
					<dd>{dateTime(until)}</dd>
				{/if}
			</dl>
			{#if !checkout?.manual}
				<!-- A provider's own page: the way out is its link. -->
				<div class="mt-4 flex justify-end">
					{#if checkout && !expired}
						<Button href={checkout.checkout_url} rel="external">{m.workspace_pay_now()}</Button>
					{:else}
						<Button onclick={renew} disabled={opening}>{m.workspace_pay_now()}</Button>
					{/if}
				</div>
			{:else if expired}
				<div class="mt-4 flex justify-end">
					<Button onclick={renew} disabled={opening}>{m.pay_new_code()}</Button>
				</div>
			{/if}
		</Card>
		{#if checkout?.manual && !expired}
			<ManualPay workspaceId={workspace.id} {checkout} manual={checkout.manual} {until} />
		{/if}
	</div>
{/if}
