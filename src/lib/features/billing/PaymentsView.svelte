<script lang="ts">
	import { IN_CARD } from '#lib/components/data/table-in-card.js';
	import Card from '#lib/components/common/Card.svelte';
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import type { ResolvedPathname } from '$app/types';
	import BillingError from './BillingError.svelte';
	import EmptyState from '#lib/components/common/EmptyState.svelte';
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
	import { withQuery } from '#lib/routes.js';
	import { cn } from '#lib/utils.js';
	import SearchIcon from '@lucide/svelte/icons/search';
	import { createInfiniteQuery, createQuery, keepPreviousData } from '@tanstack/svelte-query';
	import { paymentQuery, paymentsQuery, type Payment, type PaymentStatus } from './api';
	import { METHOD, PAYMENT_STATUSES, paymentStatusView } from './labels';
	import GoneInspector from '#lib/components/common/GoneInspector.svelte';
	import { hasCode } from '#lib/api/errors.js';
	import PaymentInspector from './PaymentInspector.svelte';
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
	// The open payment is in the address: it survives a reload and can be shared.
	const here = $derived(page.url.pathname as ResolvedPathname);
	const openId = $derived(page.url.searchParams.get('open'));
	// Looked up by id as well: a payment that a filter hides (or a refund just moved out of
	// the list in view) stays open. The inspector reads the same record, so it is one request.
	const record = createQuery(() => ({
		...paymentQuery(projectId, openId ?? ''),
		enabled: openId !== null
	}));
	const opened = $derived(
		openId === null ? undefined : (list.find((payment) => payment.id === openId) ?? record.data)
	);
	const close = () => goto(here, { reset: false });
	function review(payment: Payment) {
		reviewing = payment;
		reviewOpen = true;
	}

	// A table inside a card: its first and last cells keep the card's padding.
</script>

<Card title={m.billing_tab_payments()} flush>
	{#snippet actions()}
		{#if list.length > 0 || status || search}
			<div class="flex flex-wrap items-center gap-2">
				<div class="relative w-56 max-w-full">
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
		{/if}
	{/snippet}
	{#if payments.isPending}
		<div class="p-5"><RowsSkeleton rows={6} columns={4} /></div>
	{:else if payments.isError}
		<div class="p-5"><BillingError error={payments.error} retry={() => payments.refetch()} /></div>
	{:else if list.length === 0}
		<div class="px-5 py-2">
			{#if !status && !search}
				<EmptyState icon="credit-card" title={m.billing_no_payments()} />
			{:else}
				<EmptyState
					title={search ? m.billing_payments_empty_search() : m.billing_payments_empty_filtered()}
				/>
			{/if}
		</div>
	{:else}
		<div class={cn('transition-opacity', payments.isPlaceholderData && 'opacity-60')}>
			<Table.Root
				more={{
					has: payments.hasNextPage,
					loading: payments.isFetchingNextPage,
					load: () => payments.fetchNextPage()
				}}
				class={IN_CARD}
			>
				<Table.Header>
					<Table.Row class="hover:bg-transparent">
						<Table.Head>{m.billing_col_reference()}</Table.Head>
						<Table.Head class="hidden md:table-cell">{m.billing_col_customer()}</Table.Head>
						<Table.Head class="hidden xl:table-cell">{m.billing_col_method()}</Table.Head>
						<Table.Head class="text-right">{m.billing_col_amount()}</Table.Head>
						<Table.Head class="hidden sm:table-cell">{m.field_status()}</Table.Head>
						<Table.Head class="hidden text-right lg:table-cell">{m.field_created()}</Table.Head>
						{#if admin}
							<Table.Head class="sm:w-20">
								<span class="sr-only">{m.field_actions()}</span>
							</Table.Head>
						{/if}
					</Table.Row>
				</Table.Header>
				<Table.Body>
					{#each list as payment (payment.id)}
						<Table.Row>
							<Table.Cell>
								<!-- As wide as a reference at least: the table scrolls before one is covered. -->
								<div class="grid min-w-26 leading-tight">
									<a
										href={withQuery(here, { open: payment.id })}
										data-row
										data-sveltekit-reset="false"
										aria-current={payment.id === openId ? 'true' : undefined}
										class="w-fit rounded font-mono text-[13px] font-medium underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
										aria-label={m.billing_payment_open_named({ reference: payment.reference })}
									>
										{payment.reference}
									</a>
									<span class="truncate text-sm text-gray-11">{payment.product_name}</span>
									<span class="pt-1 text-sm sm:hidden">
										<StatusBadge
											view={paymentStatusView(payment.status)}
											class="whitespace-normal"
										/>
									</span>
								</div>
							</Table.Cell>
							<Table.Cell
								class="hidden max-w-56 truncate text-gray-11 md:table-cell"
								data-tooltip={payment.customer_email ?? undefined}
							>
								{payment.customer_email ?? m.billing_guest()}
							</Table.Cell>
							<Table.Cell class="hidden text-gray-11 xl:table-cell">
								{payment.method ? METHOD[payment.method]() : ''}
							</Table.Cell>
							<Table.Cell class="text-right font-medium tabular-nums">
								{money(payment.amount, payment.currency)}
							</Table.Cell>
							<Table.Cell class="hidden sm:table-cell">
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
	{/if}
</Card>

{#if opened}
	{#key opened.id}
		<PaymentInspector {projectId} payment={opened} onreview={review} onclose={close} />
	{/key}
{:else if openId !== null && hasCode(record.error, 'not_found')}
	<GoneInspector onclose={close} />
{/if}
{#if reviewing}
	<ReviewDialog bind:open={reviewOpen} {projectId} payment={reviewing} />
{/if}
