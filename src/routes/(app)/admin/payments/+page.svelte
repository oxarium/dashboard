<script lang="ts">
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import EmptyState from '#lib/components/common/EmptyState.svelte';
	import Card from '#lib/components/common/Card.svelte';
	import PageHeader from '#lib/components/common/PageHeader.svelte';
	import QueryError from '#lib/components/common/QueryError.svelte';
	import RowsSkeleton from '#lib/components/common/RowsSkeleton.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Select from '#lib/components/ui/select/index.js';
	import PaymentsTable from '#lib/features/admin/PaymentsTable.svelte';
	import {
		adminPaymentsQuery,
		type AdminPayment,
		type PaymentFilters
	} from '#lib/features/admin/api.js';
	import { formatNumber } from '#lib/i18n/format.js';
	import { m } from '#lib/paraglide/messages.js';
	import { to, withQuery } from '#lib/routes.js';
	import { createInfiniteQuery, keepPreviousData } from '@tanstack/svelte-query';

	const STATUSES: [AdminPayment['status'], () => string][] = [
		['pending', m.admin_pay_pending],
		['paid', m.admin_pay_paid],
		['expired', m.admin_pay_expired]
	];
	const KINDS: [AdminPayment['kind'], () => string][] = [
		['creation', m.admin_pay_creation],
		['renewal', m.admin_pay_renewal],
		['upgrade', m.admin_pay_upgrade],
		['add_on', m.admin_pay_add_on],
		['credit', m.admin_pay_credit]
	];

	const params = $derived(page.url.searchParams);
	const status = $derived(STATUSES.find(([s]) => s === params.get('status')));
	const kind = $derived(KINDS.find(([k]) => k === params.get('kind')));
	const filters = $derived<PaymentFilters>({
		...(status ? { status: status[0] } : {}),
		...(kind ? { kind: kind[0] } : {})
	});
	const filtered = $derived(Boolean(status || kind));

	const payments = createInfiniteQuery(() => ({
		...adminPaymentsQuery(filters),
		placeholderData: keepPreviousData
	}));
	const list = $derived(payments.data?.pages.flatMap((p) => p.data) ?? []);

	function set(name: 'status' | 'kind', value: string) {
		const query = Object.fromEntries(params);
		if (value) query[name] = value;
		else delete query[name];
		void goto(withQuery(to.adminPayments(), query), { replace: true, reset: false });
	}
</script>

<PageHeader title={m.nav_payments()} />

<div class="mb-3 flex flex-wrap items-center gap-2">
	<Select.Root type="single" value={status?.[0] ?? ''} onValueChange={(v) => set('status', v)}>
		<Select.Trigger size="sm" aria-label={m.admin_filter_state()} class="min-w-32">
			{status ? status[1]() : m.admin_all_states()}
		</Select.Trigger>
		<Select.Content>
			<Select.Item value="" label={m.admin_all_states()}>{m.admin_all_states()}</Select.Item>
			{#each STATUSES as [value, label] (value)}
				<Select.Item {value} label={label()}>{label()}</Select.Item>
			{/each}
		</Select.Content>
	</Select.Root>
	<Select.Root type="single" value={kind?.[0] ?? ''} onValueChange={(v) => set('kind', v)}>
		<Select.Trigger size="sm" aria-label={m.admin_filter_kind()} class="min-w-32">
			{kind ? kind[1]() : m.admin_all_payment_kinds()}
		</Select.Trigger>
		<Select.Content>
			<Select.Item value="" label={m.admin_all_payment_kinds()}>
				{m.admin_all_payment_kinds()}
			</Select.Item>
			{#each KINDS as [value, label] (value)}
				<Select.Item {value} label={label()}>{label()}</Select.Item>
			{/each}
		</Select.Content>
	</Select.Root>
	{#if filtered}
		<Button variant="ghost" size="sm" href={to.adminPayments()} data-sveltekit-replacestate>
			{m.audit_clear_filters()}
		</Button>
	{/if}
</div>

{#if payments.isError && !payments.data}
	<QueryError error={payments.error} retry={() => payments.refetch()} />
{:else}
	<Card
		title={m.nav_payments()}
		count={payments.data && !payments.hasNextPage ? formatNumber(list.length) : undefined}
		flush
	>
		{#if payments.isPending}
			<div class="px-5"><RowsSkeleton rows={8} columns={5} /></div>
		{:else if list.length === 0}
			<div class="px-5">
				<EmptyState
					icon="credit-card"
					title={filtered ? m.admin_empty_filtered() : m.admin_payments_empty()}
				/>
			</div>
		{:else}
			<div aria-busy={payments.isPlaceholderData}>
				<PaymentsTable rows={list} card />
			</div>
			{#if payments.hasNextPage}
				<div class="flex justify-center border-t border-line px-5 py-3">
					<Button
						variant="outline"
						size="sm"
						disabled={payments.isFetchingNextPage}
						onclick={() => payments.fetchNextPage()}
					>
						{m.action_load_more()}
					</Button>
				</div>
			{/if}
		{/if}
	</Card>
{/if}
