<script lang="ts">
	import { describeError } from '#lib/api/errors.js';
	import { queryClient } from '#lib/api/query-client.js';
	import EmptyState from '#lib/components/common/EmptyState.svelte';
	import QueryError from '#lib/components/common/QueryError.svelte';
	import RelativeTime from '#lib/components/common/RelativeTime.svelte';
	import RowsSkeleton from '#lib/components/common/RowsSkeleton.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Table from '#lib/components/ui/table/index.js';
	import StatusBadge from '#lib/features/fleet/StatusBadge.svelte';
	import { useShell } from '#lib/features/shell/context.svelte.js';
	import { formatNumber } from '#lib/i18n/format.js';
	import { m } from '#lib/paraglide/messages.js';
	import SendIcon from '@lucide/svelte/icons/send';
	import WebhookIcon from '@lucide/svelte/icons/webhook';
	import { createQuery } from '@tanstack/svelte-query';
	import { toast } from 'svelte-sonner';
	import { billingKeys, deliveriesQuery, resendDelivery, type WebhookDelivery } from './api';
	import { deliveryStatusView } from './labels';

	/** What the platform told the project's backend about its payments, and whether it arrived. */
	let { projectId }: { projectId: string } = $props();

	const shell = useShell();
	const developer = $derived(shell.can('developer'));
	const deliveries = createQuery(() => deliveriesQuery(projectId));

	let sending = $state<string>();
	async function resend(delivery: WebhookDelivery) {
		sending = delivery.id;
		try {
			await resendDelivery(delivery.id);
			await queryClient.invalidateQueries({ queryKey: billingKeys.deliveries(projectId) });
			toast.success(m.billing_delivery_resent({ event: delivery.event }));
		} catch (error) {
			toast.error(describeError(error));
		} finally {
			sending = undefined;
		}
	}
</script>

{#if deliveries.isPending}
	<RowsSkeleton rows={5} columns={4} />
{:else if deliveries.isError}
	<QueryError error={deliveries.error} retry={() => deliveries.refetch()} />
{:else if deliveries.data.length === 0}
	<EmptyState title={m.billing_deliveries_empty()} icon={WebhookIcon} />
{:else}
	<div class="overflow-hidden card">
		<Table.Root>
			<Table.Header>
				<Table.Row class="hover:bg-transparent">
					<Table.Head>{m.billing_col_event()}</Table.Head>
					<Table.Head>{m.field_status()}</Table.Head>
					<Table.Head class="hidden text-right md:table-cell">
						{m.billing_col_attempts()}
					</Table.Head>
					<Table.Head class="hidden text-right md:table-cell">
						{m.billing_col_response()}
					</Table.Head>
					<Table.Head class="hidden text-right sm:table-cell">{m.field_created()}</Table.Head>
					{#if developer}
						<Table.Head class="w-12"><span class="sr-only">{m.field_actions()}</span></Table.Head>
					{/if}
				</Table.Row>
			</Table.Header>
			<Table.Body>
				{#each deliveries.data as delivery (delivery.id)}
					<Table.Row>
						<Table.Cell>
							<div class="grid leading-tight">
								<span class="font-mono text-[13px] font-medium">{delivery.event}</span>
								<span class="font-mono text-[12.5px] text-gray-11">
									{delivery.payment_reference}
								</span>
							</div>
						</Table.Cell>
						<Table.Cell>
							<StatusBadge view={deliveryStatusView(delivery.status)} />
						</Table.Cell>
						<Table.Cell class="hidden text-right text-gray-11 tabular-nums md:table-cell">
							{formatNumber(delivery.attempts)}
						</Table.Cell>
						<Table.Cell class="hidden text-right text-gray-11 tabular-nums md:table-cell">
							{delivery.response_status ?? m.billing_no_response()}
						</Table.Cell>
						<Table.Cell class="hidden text-right text-gray-11 sm:table-cell">
							<RelativeTime iso={delivery.created_at} />
						</Table.Cell>
						{#if developer}
							<Table.Cell class="text-right">
								<Button
									variant="ghost"
									size="icon-sm"
									aria-label={m.billing_delivery_resend_named({
										event: delivery.event,
										reference: delivery.payment_reference
									})}
									data-tooltip={m.billing_delivery_resend()}
									disabled={sending !== undefined}
									onclick={() => resend(delivery)}
								>
									<SendIcon aria-hidden="true" />
								</Button>
							</Table.Cell>
						{/if}
					</Table.Row>
				{/each}
			</Table.Body>
		</Table.Root>
	</div>
{/if}
