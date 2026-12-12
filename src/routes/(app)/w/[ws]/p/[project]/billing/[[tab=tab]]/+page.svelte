<script lang="ts">
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import PageHeader from '#lib/components/common/PageHeader.svelte';
	import PillarUnavailable from '#lib/components/common/PillarUnavailable.svelte';
	import TabNav from '#lib/components/common/TabNav.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { billingSummaryQuery, type PaymentStatus } from '#lib/features/billing/api.js';
	import ConnectionView from '#lib/features/billing/ConnectionView.svelte';
	import OverviewView from '#lib/features/billing/OverviewView.svelte';
	import PaymentsView from '#lib/features/billing/PaymentsView.svelte';
	import ProductsView from '#lib/features/billing/ProductsView.svelte';
	import SubscriptionsView from '#lib/features/billing/SubscriptionsView.svelte';
	import WebhooksView from '#lib/features/billing/WebhooksView.svelte';
	import { useShell } from '#lib/features/shell/context.svelte.js';
	import { m } from '#lib/paraglide/messages.js';
	import { to } from '#lib/routes.js';
	import Icon from '@lucide/svelte/icons/wallet';
	import { createQuery } from '@tanstack/svelte-query';

	const shell = useShell();
	const ws = $derived(shell.workspace!);
	const project = $derived(shell.project!);
	const tab = $derived(page.params.tab ?? '');
	const href = (section?: string) => to.projectBilling(ws.slug, project.id, section);

	const summary = createQuery(() => ({
		...billingSummaryQuery(project.id),
		enabled: shell.has('billing')
	}));
	const tabs = $derived([
		{ label: m.billing_tab_overview(), href: href() },
		{
			label: m.billing_tab_payments(),
			href: href('payments'),
			count: summary.data?.awaiting_review || undefined
		},
		{ label: m.billing_tab_subscriptions(), href: href('subscriptions') },
		{ label: m.billing_tab_products(), href: href('products') },
		{ label: m.billing_tab_webhooks(), href: href('webhooks') },
		{ label: m.billing_tab_connection(), href: href('provider') }
	]);

	// The filter of the payments list lives here so "Review" on the overview can set it.
	let paymentStatus = $state<PaymentStatus | ''>('');
	let addingProduct = $state(false);
</script>

{#if !shell.has('billing')}
	<PillarUnavailable name={m.nav_billing()} icon={Icon} />
{:else}
	<PageHeader title={m.nav_billing()}>
		{#snippet actions()}
			{#if tab === 'products' && shell.can('admin')}
				<Button onclick={() => (addingProduct = true)}>{m.billing_product_add()}</Button>
			{/if}
		{/snippet}
	</PageHeader>
	<TabNav {tabs} label={m.nav_billing()} />

	{#key project.id}
		{#if tab === 'payments'}
			<PaymentsView projectId={project.id} bind:status={paymentStatus} />
		{:else if tab === 'subscriptions'}
			<SubscriptionsView projectId={project.id} />
		{:else if tab === 'products'}
			<ProductsView
				projectId={project.id}
				currency={summary.data?.currency ?? 'IDR'}
				bind:adding={addingProduct}
			/>
		{:else if tab === 'webhooks'}
			<WebhooksView projectId={project.id} />
		{:else if tab === 'provider'}
			<ConnectionView projectId={project.id} projectName={project.name} />
		{:else}
			<OverviewView
				projectId={project.id}
				connectionHref={href('provider')}
				onreview={() => {
					paymentStatus = 'awaiting_review';
					void goto(href('payments'));
				}}
			/>
		{/if}
	{/key}
{/if}
