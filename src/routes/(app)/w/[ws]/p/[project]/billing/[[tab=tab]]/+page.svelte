<script lang="ts">
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import EmptyState from '#lib/components/common/EmptyState.svelte';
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
	import SettingsView from '#lib/features/billing/SettingsView.svelte';
	import WebhooksView from '#lib/features/webhooks/WebhooksView.svelte';
	import { useShell } from '#lib/features/shell/context.svelte.js';
	import { m } from '#lib/paraglide/messages.js';
	import { to } from '#lib/routes.js';
	import ReceiptIcon from '@lucide/svelte/icons/receipt';
	import Icon from '@lucide/svelte/icons/wallet';
	import { createQuery } from '@tanstack/svelte-query';

	const shell = useShell();
	const ws = $derived(shell.workspace!);
	const project = $derived(shell.project!);
	const tab = $derived(page.params.tab ?? '');
	const href = (section?: string) => to.projectBilling(ws.slug, project.id, section);

	const env = $derived(shell.environment);
	// Payments and subscriptions name people: the API lists them for developers and above.
	const developer = $derived(shell.can('developer'));

	const summary = createQuery(() => ({
		...billingSummaryQuery(project.id, env?.id),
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
		{ label: m.billing_tab_connection(), href: href('provider') },
		{ label: m.billing_tab_settings(), href: href('settings') }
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
			{#if tab === 'products' && developer}
				<Button onclick={() => (addingProduct = true)}>{m.billing_product_add()}</Button>
			{/if}
		{/snippet}
	</PageHeader>
	<TabNav {tabs} label={m.nav_billing()} />

	{#if env}
		{#key `${project.id}/${env.id}`}
			{#if (tab === 'payments' || tab === 'subscriptions') && !developer}
				<EmptyState title={m.billing_needs_developer()} icon={ReceiptIcon} />
			{:else if tab === 'payments'}
				<PaymentsView projectId={project.id} environmentId={env.id} bind:status={paymentStatus} />
			{:else if tab === 'subscriptions'}
				<SubscriptionsView projectId={project.id} environmentId={env.id} />
			{:else if tab === 'products'}
				<ProductsView
					projectId={project.id}
					currency={summary.data?.currency ?? 'IDR'}
					bind:adding={addingProduct}
				/>
			{:else if tab === 'webhooks'}
				<WebhooksView
					environmentId={env.id}
					environmentName={env.name}
					production={env.kind === 'production'}
					projectId={project.id}
					projectName={project.name}
				/>
			{:else if tab === 'provider'}
				<ConnectionView
					owner={{ kind: 'project', id: project.id, name: project.name }}
					mode={summary.data?.mode ?? (env.kind === 'production' ? 'live' : 'test')}
				/>
			{:else if tab === 'settings'}
				<SettingsView projectId={project.id} />
			{:else}
				<OverviewView
					projectId={project.id}
					environmentId={env.id}
					connectionHref={href('provider')}
					onreview={() => {
						paymentStatus = 'awaiting_review';
						void goto(href('payments'));
					}}
				/>
			{/if}
		{/key}
	{/if}
{/if}
