<script lang="ts">
	import EmptyState from '#lib/components/common/EmptyState.svelte';
	import QueryError from '#lib/components/common/QueryError.svelte';
	import RelativeTime from '#lib/components/common/RelativeTime.svelte';
	import RowsSkeleton from '#lib/components/common/RowsSkeleton.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import * as Select from '#lib/components/ui/select/index.js';
	import * as Table from '#lib/components/ui/table/index.js';
	import StatusBadge from '#lib/features/fleet/StatusBadge.svelte';
	import { useShell } from '#lib/features/shell/context.svelte.js';
	import { money } from '#lib/i18n/format.js';
	import { m } from '#lib/paraglide/messages.js';
	import { cn } from '#lib/utils.js';
	import ReceiptIcon from '@lucide/svelte/icons/receipt';
	import SearchIcon from '@lucide/svelte/icons/search';
	import { createInfiniteQuery, keepPreviousData } from '@tanstack/svelte-query';
	import { paymentsQuery, type Payment, type PaymentStatus } from './api';
	import { METHOD, PAYMENT_STATUSES, paymentStatusView } from './labels';
	import PaymentSheet from './PaymentSheet.svelte';
	import ReviewDialog from './ReviewDialog.svelte';

	/** Every payment of the project, newest first. `status` narrows the list. */
	let {
		projectId,
		environmentId,
		status = $bindable('')
	}: { projectId: string; environmentId: string; status?: PaymentStatus | '' } = $props();

	const shell = useShell();
	const admin = $derived(shell.can('admin'));
	// The list follows the search a moment after typing stops.
	let typed = $state('');
	let search = $state('');
	$effect(() => {
		const next = typed.trim();
		const timer = setTimeout(() => (search = next), 250);
		return () => clearTimeout(timer);
	});
	const payments = createInfiniteQuery(() => ({
		...paymentsQuery(projectId, environmentId, { status, search }),
		placeholderData: keepPreviousData
	}));
	const list = $derived(payments.data?.pages.flatMap((page) => page.data) ?? []);
	const statusLabel = (value: PaymentStatus | '') =>
		value ? paymentStatusView(value).label : m.billing_status_all();

	let reviewing = $state<Payment>();
	let reviewOpen = $state(false);
	let opened = $state<Payment>();
	let sheetOpen = $state(false);
	function review(payment: Payment) {
		sheetOpen = false;
		reviewing = payment;
		reviewOpen = true;
	}
</script>

{#if payments.isPending}
	<RowsSkeleton rows={6} columns={4} />
{:else if payments.isError}
	<QueryError error={payments.error} retry={() => payments.refetch()} />
{:else if list.length === 0 && !status && !search}
	<EmptyState title={m.billing_no_payments()} icon={ReceiptIcon} />
{:else}
	<div class="mb-3 flex flex-wrap gap-2">
		<div class="relative min-w-48 flex-1 sm:max-w-xs">
			<SearchIcon
				class="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-gray-10"
				aria-hidden="true"
			/>
			<Input
				type="search"
				bind:value={typed}
				aria-label={m.billing_search()}
				placeholder={m.billing_search()}
				maxlength={100}
				autocomplete="off"
				autocapitalize="none"
				spellcheck={false}
				class="pl-8"
			/>
		</div>
		<Select.Root
			type="single"
			value={status}
			onValueChange={(value) => (status = value as PaymentStatus | '')}
		>
			<Select.Trigger class="w-auto" aria-label={m.field_status()}>
				{statusLabel(status)}
			</Select.Trigger>
			<Select.Content>
				{#each ['', ...PAYMENT_STATUSES] as const as option (option)}
					<Select.Item value={option} label={statusLabel(option)}>
						{statusLabel(option)}
					</Select.Item>
				{/each}
			</Select.Content>
		</Select.Root>
	</div>
	{#if list.length === 0}
		<EmptyState
			title={search ? m.billing_payments_empty_search() : m.billing_payments_empty_filtered()}
		/>
	{:else}
		<div
			class={cn(
				'overflow-hidden card transition-opacity',
				payments.isPlaceholderData && 'opacity-60'
			)}
		>
			<Table.Root>
				<Table.Header>
					<Table.Row class="hover:bg-transparent">
						<Table.Head>{m.billing_col_reference()}</Table.Head>
						<Table.Head class="hidden md:table-cell">{m.billing_col_customer()}</Table.Head>
						<Table.Head class="hidden xl:table-cell">{m.billing_col_method()}</Table.Head>
						<Table.Head class="text-right">{m.billing_col_amount()}</Table.Head>
						<Table.Head>{m.field_status()}</Table.Head>
						<Table.Head class="hidden text-right lg:table-cell">{m.field_created()}</Table.Head>
						{#if admin}
							<Table.Head class="w-20"><span class="sr-only">{m.field_actions()}</span></Table.Head>
						{/if}
					</Table.Row>
				</Table.Header>
				<Table.Body>
					{#each list as payment (payment.id)}
						<Table.Row>
							<Table.Cell>
								<div class="grid leading-tight">
									<button
										type="button"
										class="w-fit rounded font-mono text-[13px] font-medium underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
										aria-label={m.billing_payment_open_named({ reference: payment.reference })}
										onclick={() => {
											opened = payment;
											sheetOpen = true;
										}}
									>
										{payment.reference}
									</button>
									<span class="truncate text-sm text-gray-11">{payment.product_name}</span>
								</div>
							</Table.Cell>
							<Table.Cell class="hidden max-w-56 truncate text-gray-11 md:table-cell">
								{payment.customer_email ?? m.billing_guest()}
							</Table.Cell>
							<Table.Cell class="hidden text-gray-11 xl:table-cell">
								{payment.method ? METHOD[payment.method]() : ''}
							</Table.Cell>
							<Table.Cell class="text-right font-medium tabular-nums">
								{money(payment.amount, payment.currency)}
							</Table.Cell>
							<Table.Cell>
								<StatusBadge view={paymentStatusView(payment.status)} />
							</Table.Cell>
							<Table.Cell class="hidden text-right text-gray-11 lg:table-cell">
								<RelativeTime iso={payment.created_at} />
							</Table.Cell>
							{#if admin}
								<Table.Cell class="text-right">
									{#if payment.status === 'awaiting_review'}
										<Button
											variant="outline"
											size="sm"
											aria-label={m.billing_review_title({ reference: payment.reference })}
											onclick={() => review(payment)}
										>
											{m.billing_review_open()}
										</Button>
									{/if}
								</Table.Cell>
							{/if}
						</Table.Row>
					{/each}
				</Table.Body>
			</Table.Root>
		</div>
		{#if payments.hasNextPage}
			<div class="mt-3 flex justify-center">
				<Button
					variant="outline"
					size="sm"
					disabled={payments.isFetchingNextPage}
					onclick={() => payments.fetchNextPage()}
				>
					{payments.isFetchingNextPage ? m.state_loading() : m.action_load_more()}
				</Button>
			</div>
		{/if}
	{/if}
{/if}

{#if opened}
	<PaymentSheet bind:open={sheetOpen} {projectId} payment={opened} onreview={review} />
{/if}
{#if reviewing}
	<ReviewDialog bind:open={reviewOpen} {projectId} payment={reviewing} />
{/if}
