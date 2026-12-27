<script lang="ts">
	import { IN_CARD } from '#lib/components/data/table-in-card.js';
	import Card from '#lib/components/common/Card.svelte';
	import { toastFailure } from '#lib/components/common/failure-toast.js';
	import { queryClient } from '#lib/api/query-client.js';
	import ConfirmDialog from '#lib/components/common/ConfirmDialog.svelte';
	import CopyButton from '#lib/components/common/CopyButton.svelte';
	import EmptyState from '#lib/components/common/EmptyState.svelte';
	import QueryError from '#lib/components/common/QueryError.svelte';
	import RelativeTime from '#lib/components/common/RelativeTime.svelte';
	import RowsSkeleton from '#lib/components/common/RowsSkeleton.svelte';
	import Switch from '#lib/components/common/Switch.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Select from '#lib/components/ui/select/index.js';
	import { Skeleton } from '#lib/components/ui/skeleton/index.js';
	import * as Table from '#lib/components/ui/table/index.js';
	import { deliveryStatusView } from '#lib/features/billing/labels.js';
	import StatusBadge from '#lib/features/fleet/StatusBadge.svelte';
	import { useShell } from '#lib/features/shell/context.svelte.js';
	import { dateTime, formatNumber } from '#lib/i18n/format.js';
	import { m } from '#lib/paraglide/messages.js';
	import PencilIcon from '@lucide/svelte/icons/pencil';
	import RotateCwIcon from '@lucide/svelte/icons/rotate-cw';
	import SendIcon from '@lucide/svelte/icons/send';
	import Trash2Icon from '@lucide/svelte/icons/trash-2';
	import { createInfiniteQuery, createQuery } from '@tanstack/svelte-query';
	import { toast } from 'svelte-sonner';
	import {
		deleteWebhook,
		deliveriesQuery,
		webhookLimit,
		redeliver,
		rotateSigningKey,
		testWebhook,
		updateWebhook,
		webhookKeys,
		webhooksQuery,
		type Webhook,
		type WebhookDelivery,
		type WebhookDeliveryStatus
	} from './api';
	import EndpointDialog from './EndpointDialog.svelte';

	/**
	 * Where the platform tells an environment's backend what happened (a user signed up, was
	 * banned, later a payment), whether each message arrived, and the key that signs them.
	 */
	let {
		environmentId,
		environmentName,
		production,
		projectId,
		projectName
	}: {
		environmentId: string;
		environmentName: string;
		production: boolean;
		projectId: string;
		projectName: string;
	} = $props();

	const shell = useShell();
	// What production is told is an admin's to change; a preview's, a developer's.
	const mayEdit = $derived(shell.can(production ? 'admin' : 'developer'));
	// Reading endpoints and deliveries, sending a test or a delivery again: developers, everywhere.
	const developer = $derived(shell.can('developer'));
	const admin = $derived(shell.can('admin'));
	const webhooks = createQuery(() => ({ ...webhooksQuery(environmentId), enabled: developer }));
	const refresh = () => queryClient.invalidateQueries({ queryKey: webhookKeys.all(environmentId) });

	// --- endpoints
	let dialogOpen = $state(false);
	let editing = $state<Webhook>();
	let removing = $state<Webhook>();
	let removeOpen = $state(false);
	let busy = $state<string>();
	async function act(id: string, action: () => Promise<unknown>) {
		busy = id;
		try {
			await action();
			await refresh();
		} catch (error) {
			toastFailure(error);
		} finally {
			busy = undefined;
		}
	}
	const REASON: Record<string, () => string> = {
		timeout: m.webhook_error_timeout,
		connection_refused: m.webhook_error_connection_refused,
		tls_error: m.webhook_error_tls_error,
		dns_error: m.webhook_error_dns_error,
		connection_error: m.webhook_error_connection_error,
		response_too_large: m.webhook_error_response_too_large,
		invalid_url: m.webhook_error_invalid_url,
		private_address: m.webhook_error_private_address
	};
	/** Why a delivery did not arrive, in words (an unknown code from a newer server as it is). */
	const reason = (code: string) => REASON[code]?.() ?? code;
	const test = (endpoint: Webhook) =>
		act(endpoint.id, async () => {
			const sent = await testWebhook(endpoint.id);
			if (sent.status === 'delivered')
				toast.success(m.webhook_test_delivered({ status: sent.response_status ?? 200 }));
			else
				toast.error(
					m.webhook_test_failed({
						reason: sent.error
							? reason(sent.error)
							: String(sent.response_status ?? m.webhook_no_response())
					})
				);
		});
	const events = (endpoint: Webhook) =>
		endpoint.events.includes('*') ? m.webhook_events_all() : endpoint.events.join(', ');

	// --- deliveries of one endpoint
	let picked = $state<string>();
	const selected = $derived(
		webhooks.data?.data.find((endpoint) => endpoint.id === picked) ?? webhooks.data?.data[0]
	);
	let status = $state<WebhookDeliveryStatus>();
	const STATUSES = ['delivered', 'retrying', 'failed'] as const;
	const deliveries = createInfiniteQuery(() => ({
		...deliveriesQuery(environmentId, selected?.id ?? '', status),
		enabled: selected !== undefined
	}));
	const rows = $derived(deliveries.data?.pages.flatMap((page) => page.data) ?? []);
	const again = (delivery: WebhookDelivery) =>
		act(delivery.id, async () => {
			await redeliver(delivery.id);
			toast.success(m.webhook_redelivered({ event: delivery.event }));
		});
	const response = (delivery: WebhookDelivery) =>
		delivery.response_status ?? (delivery.error ? reason(delivery.error) : m.webhook_no_response());

	// --- signing key
	let rotateOpen = $state(false);
	async function rotate() {
		await rotateSigningKey(projectId, production ? 'production' : 'preview');
		await refresh();
		toast.success(m.webhook_key_rotated());
	}

	// A table inside a card: its first and last cells keep the card's padding.
</script>

{#if !developer}
	<EmptyState title={m.webhook_needs_developer()} />
{:else if webhooks.isPending}
	<div class="grid gap-5" aria-busy="true">
		<Skeleton class="h-32 rounded-xl" />
		<Skeleton class="h-48 rounded-xl" />
	</div>
{:else if webhooks.isError}
	<QueryError error={webhooks.error} retry={() => webhooks.refetch()} />
{:else}
	{@const list = webhooks.data.data}
	{@const max = webhookLimit(webhooks.data)}
	{@const [current, previous] = webhooks.data.signing_keys}
	<!-- The endpoints and the key that signs for them side by side; what was sent below, across the
	     whole width, so each address and order number reads in full. -->
	<div class="grid gap-6">
		<div class="grid gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(19rem,1fr)]">
			<Card
				title={m.webhook_endpoints()}
				count={list.length > 0 ? m.webhook_count({ count: list.length, max }) : undefined}
				flush
				class="min-w-0"
			>
				{#snippet actions()}
					{#if mayEdit}
						<Button
							size="sm"
							disabled={list.length >= max}
							onclick={() => {
								editing = undefined;
								dialogOpen = true;
							}}
						>
							{m.webhook_add()}
						</Button>
					{/if}
				{/snippet}
				{#if list.length === 0}
					<div class="px-5 py-2">
						<EmptyState icon="activity" title={m.webhook_empty({ env: environmentName })} />
					</div>
				{:else}
					<ul class="rows" aria-label={m.webhook_endpoints()}>
						{#each list as endpoint (endpoint.id)}
							<li class="row flex-wrap gap-x-3 gap-y-2 py-3">
								<div class="grid min-w-0 flex-1 basis-64 gap-1">
									<span
										class="truncate font-mono text-[13px] font-medium"
										data-tooltip={endpoint.url}
									>
										{endpoint.url}
									</span>
									<span
										class="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[13px] text-gray-11"
									>
										<span
											class={endpoint.events.includes('*')
												? ''
												: 'truncate font-mono text-[12.5px]'}
										>
											{events(endpoint)}
										</span>
										{#if endpoint.disabled_reason === 'failing'}
											<span class="text-danger-text">{m.webhook_failing()}</span>
										{:else if endpoint.last_delivery}
											<span class="inline-flex items-center gap-1.5">
												<StatusBadge view={deliveryStatusView(endpoint.last_delivery.status)} />
												<RelativeTime iso={endpoint.last_delivery.at} />
											</span>
										{:else}
											<span>{m.webhook_never()}</span>
										{/if}
									</span>
								</div>
								<div class="flex items-center gap-1">
									<Button
										variant="ghost"
										size="icon-sm"
										aria-label={m.webhook_test_named({ url: endpoint.url })}
										data-tooltip={m.webhook_test()}
										disabled={busy !== undefined}
										onclick={() => test(endpoint)}
									>
										<SendIcon aria-hidden="true" />
									</Button>
									{#if mayEdit}
										<Button
											variant="ghost"
											size="icon-sm"
											aria-label={m.webhook_edit_named({ url: endpoint.url })}
											onclick={() => {
												editing = endpoint;
												dialogOpen = true;
											}}
										>
											<PencilIcon aria-hidden="true" />
										</Button>
										<Button
											variant="ghost"
											size="icon-sm"
											aria-label={m.webhook_remove_named({ url: endpoint.url })}
											onclick={() => {
												removing = endpoint;
												removeOpen = true;
											}}
										>
											<Trash2Icon aria-hidden="true" />
										</Button>
									{/if}
								</div>
								<Switch
									checked={endpoint.enabled}
									label={m.webhook_enabled_named({ url: endpoint.url })}
									disabled={!mayEdit || busy !== undefined}
									onchange={(next) =>
										act(endpoint.id, () => updateWebhook(endpoint.id, { enabled: next }))}
								/>
							</li>
						{/each}
					</ul>
				{/if}
			</Card>

			{#if current}
				<Card title={production ? m.webhook_key() : m.webhook_key_previews()} flush class="min-w-0">
					{#snippet actions()}
						{#if admin}
							<Button variant="outline" size="sm" onclick={() => (rotateOpen = true)}>
								{m.webhook_key_rotate()}
							</Button>
						{/if}
					{/snippet}
					<dl class="rows">
						<div class="row gap-3">
							<dt class="w-24 shrink-0 text-[13px] text-gray-11">{m.webhook_key_id()}</dt>
							<dd
								class="min-w-0 flex-1 truncate font-mono text-[13px]"
								data-tooltip={current.key_id}
							>
								{current.key_id}
							</dd>
						</div>
						<div class="row gap-3">
							<dt class="w-24 shrink-0 text-[13px] text-gray-11">{m.webhook_key_public()}</dt>
							<dd class="flex min-w-0 flex-1 items-center gap-1">
								<span
									class="min-w-0 flex-1 truncate font-mono text-[13px]"
									data-tooltip={current.public_key}
								>
									{current.public_key}
								</span>
								<CopyButton
									value={current.public_key}
									label="{m.action_copy()}: {m.webhook_key_public()}"
									variant="ghost"
									size="icon-sm"
								/>
							</dd>
						</div>
					</dl>
					{#if previous?.retires_at}
						<p class="border-t border-line px-5 py-3 text-[13px] text-gray-11">
							{m.webhook_key_previous({ id: previous.key_id, time: dateTime(previous.retires_at) })}
						</p>
					{/if}
				</Card>
			{/if}
		</div>

		{#if selected}
			<Card title={m.webhook_deliveries()} flush>
				{#snippet actions()}
					<div class="flex flex-wrap items-center gap-2">
						{#if list.length > 1}
							<Select.Root
								type="single"
								value={selected.id}
								onValueChange={(next) => (picked = next)}
							>
								<Select.Trigger
									size="sm"
									class="max-w-64 font-mono text-[12.5px]"
									aria-label={m.webhook_endpoint()}
								>
									<span class="truncate">{new URL(selected.url).host}</span>
								</Select.Trigger>
								<Select.Content>
									{#each list as endpoint (endpoint.id)}
										<Select.Item value={endpoint.id} label={endpoint.url}>
											<span class="font-mono text-[12.5px]">{endpoint.url}</span>
										</Select.Item>
									{/each}
								</Select.Content>
							</Select.Root>
						{/if}
						<Select.Root
							type="single"
							value={status ?? 'any'}
							onValueChange={(next) => (status = STATUSES.find((option) => option === next))}
						>
							<Select.Trigger size="sm" aria-label={m.field_status()}>
								{status ? deliveryStatusView(status).label : m.webhook_status_any()}
							</Select.Trigger>
							<Select.Content>
								<Select.Item value="any" label={m.webhook_status_any()}>
									{m.webhook_status_any()}
								</Select.Item>
								{#each STATUSES as option (option)}
									<Select.Item value={option} label={deliveryStatusView(option).label}>
										{deliveryStatusView(option).label}
									</Select.Item>
								{/each}
							</Select.Content>
						</Select.Root>
					</div>
				{/snippet}
				{#if deliveries.isPending}
					<div class="p-5"><RowsSkeleton rows={5} columns={4} /></div>
				{:else if deliveries.isError}
					<div class="p-5">
						<QueryError error={deliveries.error} retry={() => deliveries.refetch()} />
					</div>
				{:else if rows.length === 0}
					<div class="px-5 py-2">
						<EmptyState
							title={status ? m.webhook_deliveries_none() : m.webhook_deliveries_empty()}
						/>
					</div>
				{:else}
					<div>
						<Table.Root
							more={{
								has: deliveries.hasNextPage,
								loading: deliveries.isFetchingNextPage,
								load: () => deliveries.fetchNextPage()
							}}
							class={IN_CARD}
						>
							<Table.Header>
								<Table.Row class="hover:bg-transparent">
									<Table.Head>{m.webhook_col_event()}</Table.Head>
									<Table.Head class="hidden md:table-cell">{m.webhook_col_subject()}</Table.Head>
									<Table.Head>{m.field_status()}</Table.Head>
									<Table.Head class="hidden text-right md:table-cell">
										{m.webhook_col_attempts()}
									</Table.Head>
									<Table.Head class="hidden md:table-cell">{m.webhook_col_response()}</Table.Head>
									<Table.Head class="hidden text-right sm:table-cell">
										{m.field_created()}
									</Table.Head>
									{#if developer}
										<Table.Head class="w-12">
											<span class="sr-only">{m.field_actions()}</span>
										</Table.Head>
									{/if}
								</Table.Row>
							</Table.Header>
							<Table.Body>
								{#each rows as delivery (delivery.id)}
									<Table.Row>
										<Table.Cell>
											<span class="font-mono text-[13px] font-medium">{delivery.event}</span>
										</Table.Cell>
										<Table.Cell class="hidden text-gray-11 md:table-cell">
											<span class="block max-w-40 truncate" title={delivery.subject ?? undefined}>
												{delivery.subject ?? '—'}
											</span>
										</Table.Cell>
										<Table.Cell>
											<div
												class="flex items-center gap-2 whitespace-nowrap max-sm:flex-wrap max-sm:gap-y-0 max-sm:whitespace-normal"
											>
												<StatusBadge view={deliveryStatusView(delivery.status)} />
												{#if delivery.next_attempt_at}
													<span class="text-[12.5px] text-gray-11">
														{m.webhook_next_attempt()}
														<RelativeTime iso={delivery.next_attempt_at} />
													</span>
												{/if}
											</div>
										</Table.Cell>
										<Table.Cell class="hidden text-right text-gray-11 tabular-nums md:table-cell">
											{formatNumber(delivery.attempts)}
										</Table.Cell>
										<Table.Cell class="hidden text-gray-11 tabular-nums md:table-cell">
											<span
												class="flex max-w-44 items-baseline gap-2"
												title={String(response(delivery))}
											>
												<span class="min-w-0 truncate font-mono text-[12.5px]">
													{response(delivery)}
												</span>
												{#if delivery.duration_ms !== null}
													<span class="shrink-0 text-[12.5px]">
														{formatNumber(delivery.duration_ms)} ms
													</span>
												{/if}
											</span>
										</Table.Cell>
										<Table.Cell class="hidden text-right text-gray-11 sm:table-cell">
											<RelativeTime iso={delivery.created_at} />
										</Table.Cell>
										{#if developer}
											<Table.Cell class="text-right">
												<Button
													variant="ghost"
													size="icon-sm"
													aria-label={m.webhook_redeliver_named({ event: delivery.event })}
													data-tooltip={selected?.enabled
														? m.webhook_redeliver()
														: m.webhook_endpoint_off()}
													disabled={busy !== undefined || !selected?.enabled}
													onclick={() => again(delivery)}
												>
													<RotateCwIcon aria-hidden="true" />
												</Button>
											</Table.Cell>
										{/if}
									</Table.Row>
								{/each}
							</Table.Body>
						</Table.Root>
					</div>
				{/if}
			</Card>
		{/if}
	</div>
{/if}

{#if mayEdit}
	<EndpointDialog bind:open={dialogOpen} {environmentId} {editing} />
{/if}
{#if removing}
	{@const endpoint = removing}
	<ConfirmDialog
		bind:open={removeOpen}
		title={m.webhook_remove_title({ url: endpoint.url })}
		description={m.webhook_remove_body()}
		confirmLabel={m.action_remove()}
		onConfirm={async () => {
			await deleteWebhook(endpoint.id);
			await refresh();
			toast.success(m.webhook_removed());
		}}
	/>
{/if}
<ConfirmDialog
	bind:open={rotateOpen}
	tone="default"
	title={production
		? m.webhook_key_rotate_title({ project: projectName })
		: m.webhook_key_rotate_title_previews({ project: projectName })}
	description={production ? m.webhook_key_rotate_body() : m.webhook_key_rotate_body_previews()}
	confirmLabel={m.webhook_key_rotate()}
	onConfirm={rotate}
/>
