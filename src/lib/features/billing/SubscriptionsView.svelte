<script lang="ts">
	import { IN_CARD } from '#lib/components/data/table-in-card.js';
	import Card from '#lib/components/common/Card.svelte';
	import BillingError from './BillingError.svelte';
	import EmptyState from '#lib/components/common/EmptyState.svelte';
	import RowsSkeleton from '#lib/components/common/RowsSkeleton.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Select from '#lib/components/ui/select/index.js';
	import * as Table from '#lib/components/ui/table/index.js';
	import StatusBadge from '#lib/features/fleet/StatusBadge.svelte';
	import { queryClient } from '#lib/api/query-client.js';
	import ConfirmDialog from '#lib/components/common/ConfirmDialog.svelte';
	import { toast } from 'svelte-sonner';
	import { useShell } from '#lib/features/shell/context.svelte.js';
	import { relativeTime, shortDate } from '#lib/i18n/format.js';
	import { m } from '#lib/paraglide/messages.js';
	import { to } from '#lib/routes.js';
	import { cn } from '#lib/utils.js';
	import { createInfiniteQuery, keepPreviousData } from '@tanstack/svelte-query';
	import {
		billingKeys,
		cancelSubscription,
		SUBSCRIPTION_STATUSES,
		subscriptionsQuery,
		type Subscription,
		type SubscriptionStatus
	} from './api';
	import { priceLabel, subscriptionStatusView } from './labels';

	/**
	 * Who pays for a plan and until when, newest first. Nothing is charged automatically:
	 * the platform reminds the customer, and the period moves when they pay again.
	 */
	let { projectId, environmentId }: { projectId: string; environmentId: string } = $props();

	const shell = useShell();
	const admin = $derived(shell.can('admin'));
	let status = $state<SubscriptionStatus | ''>('');
	const subscriptions = createInfiniteQuery(() => ({
		...subscriptionsQuery(projectId, environmentId, status),
		placeholderData: keepPreviousData
	}));
	const list = $derived(subscriptions.data?.pages.flatMap((page) => page.data) ?? []);
	const statusLabel = (value: SubscriptionStatus | '') =>
		value ? subscriptionStatusView(value).label : m.billing_sub_all();

	let canceling = $state<Subscription>();
	let cancelOpen = $state(false);
	async function cancel(subscription: Subscription) {
		await cancelSubscription(projectId, subscription.id);
		await queryClient.invalidateQueries({ queryKey: billingKeys.all(projectId) });
		toast.success(m.billing_sub_canceled_toast());
	}

	// A table inside a card: its first and last cells keep the card's padding.
</script>

<Card title={m.billing_tab_subscriptions()} flush>
	{#snippet actions()}
		{#if list.length > 0 || status}
			<Select.Root
				type="single"
				value={status}
				onValueChange={(value) => (status = value as SubscriptionStatus | '')}
			>
				<Select.Trigger class="w-auto" aria-label={m.field_status()}>
					{statusLabel(status)}
				</Select.Trigger>
				<Select.Content>
					{#each ['', ...SUBSCRIPTION_STATUSES] as const as option (option)}
						<Select.Item value={option} label={statusLabel(option)}>
							{statusLabel(option)}
						</Select.Item>
					{/each}
				</Select.Content>
			</Select.Root>
		{/if}
	{/snippet}
	{#if subscriptions.isPending}
		<div class="p-5"><RowsSkeleton rows={6} columns={4} /></div>
	{:else if subscriptions.isError}
		<div class="p-5">
			<BillingError error={subscriptions.error} retry={() => subscriptions.refetch()} />
		</div>
	{:else if list.length === 0}
		<div class="px-5 py-2">
			{#if status}
				<EmptyState title={m.billing_sub_empty_filtered()} />
			{:else}
				<EmptyState icon="repeat" title={m.billing_sub_empty()} />
			{/if}
		</div>
	{:else}
		<div class={cn('transition-opacity', subscriptions.isPlaceholderData && 'opacity-60')}>
			<Table.Root
				more={{
					has: subscriptions.hasNextPage,
					loading: subscriptions.isFetchingNextPage,
					load: () => subscriptions.fetchNextPage()
				}}
				class={IN_CARD}
			>
				<Table.Header>
					<Table.Row class="hover:bg-transparent">
						<Table.Head>{m.billing_col_customer()}</Table.Head>
						<Table.Head class="hidden md:table-cell">{m.billing_sub_col_plan()}</Table.Head>
						<Table.Head class="hidden sm:table-cell">{m.field_status()}</Table.Head>
						<Table.Head class="hidden text-right sm:table-cell">
							{m.billing_sub_col_until()}
						</Table.Head>
						<Table.Head class="hidden text-right lg:table-cell">
							{m.billing_sub_col_since()}
						</Table.Head>
						{#if admin}
							<Table.Head class="w-20"><span class="sr-only">{m.field_actions()}</span></Table.Head>
						{/if}
					</Table.Row>
				</Table.Header>
				<Table.Body>
					{#each list as subscription (subscription.id)}
						<Table.Row>
							<Table.Cell class="max-w-64">
								<div class="grid min-w-0 leading-tight">
									{#if subscription.user_id && shell.has('auth') && shell.has('auth_accounts')}
										<a
											href={to.projectUser(
												shell.workspace?.slug ?? '',
												projectId,
												subscription.user_id
											)}
											class="w-fit max-w-full truncate rounded font-medium underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
										>
											{subscription.customer_email || m.billing_customer_gone()}
										</a>
									{:else}
										<span class="truncate font-medium">
											{subscription.customer_email || m.billing_customer_gone()}
										</span>
									{/if}
									<span class="truncate text-sm text-gray-11 md:hidden">
										{subscription.product_name || m.billing_product_gone()}
									</span>
									<!-- On a phone the state is under the customer, who then has the row. -->
									<span
										class="flex flex-wrap items-center gap-x-2 pt-1 text-sm whitespace-normal sm:hidden"
									>
										<StatusBadge view={subscriptionStatusView(subscription.status)} />
										<span class="text-gray-11 tabular-nums">
											{m.billing_sub_col_until()}
											{shortDate(subscription.current_period_end)}
										</span>
									</span>
								</div>
							</Table.Cell>
							<Table.Cell class="hidden md:table-cell">
								<!-- As wide as its longer line, so a tight table narrows the customer instead. -->
								<div class="grid w-max leading-tight">
									<!-- An archived product leaves no name and no price behind. -->
									<span>{subscription.product_name || m.billing_product_gone()}</span>
									{#if subscription.product_name}
										<span class="text-sm text-gray-11 tabular-nums">
											{priceLabel(subscription)}
										</span>
									{/if}
								</div>
							</Table.Cell>
							<Table.Cell class="hidden sm:table-cell">
								<StatusBadge view={subscriptionStatusView(subscription.status)} />
							</Table.Cell>
							<Table.Cell class="hidden text-right sm:table-cell">
								<div class="ml-auto grid w-max leading-tight">
									<span class="tabular-nums">{shortDate(subscription.current_period_end)}</span>
									{#if subscription.status === 'ending' && subscription.reminder_sent_at}
										<span class="text-[13px] text-gray-11">
											{m.billing_sub_reminded({
												when: relativeTime(subscription.reminder_sent_at)
											})}
										</span>
									{/if}
								</div>
							</Table.Cell>
							<Table.Cell class="hidden text-right text-gray-11 lg:table-cell">
								<div class="ml-auto grid w-max leading-tight">
									<span class="tabular-nums">{shortDate(subscription.started_at)}</span>
									{#if subscription.renewals > 0}
										<span class="text-[13px]">
											{m.billing_sub_renewals({ count: subscription.renewals })}
										</span>
									{/if}
								</div>
							</Table.Cell>
							{#if admin}
								<Table.Cell class="text-right">
									{#if subscription.status === 'active' || subscription.status === 'ending'}
										<Button
											variant="ghost"
											size="sm"
											aria-label={m.billing_sub_cancel_named({
												email: subscription.customer_email
											})}
											onclick={() => {
												canceling = subscription;
												cancelOpen = true;
											}}
										>
											{m.billing_sub_cancel()}
										</Button>
									{/if}
								</Table.Cell>
							{/if}
						</Table.Row>
					{/each}
				</Table.Body>
			</Table.Root>
		</div>
	{/if}
</Card>

{#if canceling}
	{@const subscription = canceling}
	<ConfirmDialog
		bind:open={cancelOpen}
		title={m.billing_sub_cancel_title({
			plan: subscription.product_name,
			email: subscription.customer_email
		})}
		description={m.billing_sub_cancel_body({ date: shortDate(subscription.current_period_end) })}
		confirmLabel={m.billing_sub_cancel()}
		onConfirm={() => cancel(subscription)}
	/>
{/if}
