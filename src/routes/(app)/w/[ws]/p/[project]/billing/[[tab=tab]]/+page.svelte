<script lang="ts">
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import EmptyState from '#lib/components/common/EmptyState.svelte';
	import PageHeader from '#lib/components/common/PageHeader.svelte';
	import PillarUnavailable from '#lib/components/common/PillarUnavailable.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { billingSummaryQuery, type PaymentStatus } from '#lib/features/billing/api.js';
	import SignInFirst from '#lib/features/billing/SignInFirst.svelte';
	import { projectAuthQuery } from '#lib/features/enduser/api.js';
	import ConnectionView from '#lib/features/billing/ConnectionView.svelte';
	import OverviewView from '#lib/features/billing/OverviewView.svelte';
	import PaymentsView from '#lib/features/billing/PaymentsView.svelte';
	import ProductsView from '#lib/features/billing/ProductsView.svelte';
	import SubscriptionsView from '#lib/features/billing/SubscriptionsView.svelte';
	import SettingsView from '#lib/features/billing/SettingsView.svelte';
	import WebhooksView from '#lib/features/webhooks/WebhooksView.svelte';
	import { useShell } from '#lib/features/shell/context.svelte.js';
	import { navCounts } from '#lib/features/shell/nav-counts.svelte.js';
	import { m } from '#lib/paraglide/messages.js';
	import { to } from '#lib/routes.js';
	import { createQuery } from '@tanstack/svelte-query';

	const shell = useShell();
	const ws = $derived(shell.workspace!);
	const project = $derived(shell.project!);
	const tab = $derived(page.params.tab ?? '');
	const TITLE: Record<string, () => string> = {
		payments: m.billing_tab_payments,
		subscriptions: m.billing_tab_subscriptions,
		products: m.billing_tab_products,
		webhooks: m.billing_tab_webhooks,
		provider: m.billing_tab_connection,
		settings: m.billing_tab_settings
	};
	const href = (section?: string) => to.projectBilling(ws.slug, project.id, section);

	const env = $derived(shell.environment);
	// Payments and subscriptions name people: the API lists them for developers and above.
	const developer = $derived(shell.can('developer'));

	// Billing follows sign-in: while that is off the API refuses these questions (409), so the
	// page says so without asking. Products, webhooks, the provider and settings work before it.
	const auth = createQuery(() => ({
		...projectAuthQuery(project.id),
		enabled: shell.has('billing')
	}));
	const off = $derived(auth.data?.enabled === false);
	const needsSignIn = $derived(tab === '' || tab === 'payments' || tab === 'subscriptions');
	const summary = createQuery(() => ({
		...billingSummaryQuery(project.id, env?.id),
		enabled: shell.has('billing') && auth.data?.enabled === true
	}));
	// Payments waiting for review are counted beside the page's name in the second column.
	$effect(() => {
		navCounts['billing-payments'] = summary.data?.awaiting_review ?? 0;
		return () => delete navCounts['billing-payments'];
	});

	// The filter of the payments list lives here so "Review" on the overview can set it.
	let paymentStatus = $state<PaymentStatus | ''>('');
	let addingProduct = $state(false);
</script>

{#if !shell.has('billing')}
	<PillarUnavailable name={m.nav_billing()} />
{:else}
	<PageHeader title={(TITLE[tab] ?? m.nav_billing)()}>
		{#snippet actions()}
			{#if tab === 'products' && developer}
				<Button onclick={() => (addingProduct = true)}>{m.billing_product_add()}</Button>
			{/if}
		{/snippet}
	</PageHeader>

	{#if env}
		{#key `${project.id}/${env.id}`}
			{#if needsSignIn && off}
				<SignInFirst />
			{:else if needsSignIn && !auth.data && !auth.isError}
				<!-- The answer about sign-in comes first. -->
			{:else if (tab === 'payments' || tab === 'subscriptions') && !developer}
				<EmptyState title={m.billing_needs_developer()} />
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
