<script lang="ts" module>
	import { tabIntent } from '#lib/components/common/Lazy.svelte';

	// The sections after the overview load when they are opened, or when the pointer or the
	// focus reaches their tab.
	const VIEWS = {
		payments: () => import('#lib/features/billing/PaymentsView.svelte'),
		subscriptions: () => import('#lib/features/billing/SubscriptionsView.svelte'),
		products: () => import('#lib/features/billing/ProductsView.svelte'),
		webhooks: () => import('#lib/features/webhooks/WebhooksView.svelte'),
		provider: () => import('#lib/features/billing/ConnectionView.svelte'),
		settings: () => import('#lib/features/billing/SettingsView.svelte')
	};
	const onintent = tabIntent(VIEWS);
</script>

<script lang="ts">
	import Lazy from '#lib/components/common/Lazy.svelte';
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import EmptyState from '#lib/components/common/EmptyState.svelte';
	import PageHeader from '#lib/components/common/PageHeader.svelte';
	import PillarUnavailable from '#lib/components/common/PillarUnavailable.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { billingSummaryQuery, type PaymentStatus } from '#lib/features/billing/api.js';
	import SignInFirst from '#lib/features/billing/SignInFirst.svelte';
	import { projectAuthQuery } from '#lib/features/enduser/api.js';
	import OverviewView from '#lib/features/billing/OverviewView.svelte';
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

<svelte:document onpointerover={onintent} onfocusin={onintent} ontouchstart={onintent} />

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
				<Lazy load={VIEWS.payments}>
					{#snippet children(PaymentsView)}
						<PaymentsView
							projectId={project.id}
							environmentId={env.id}
							bind:status={paymentStatus}
						/>
					{/snippet}
				</Lazy>
			{:else if tab === 'subscriptions'}
				<Lazy load={VIEWS.subscriptions}>
					{#snippet children(SubscriptionsView)}
						<SubscriptionsView projectId={project.id} environmentId={env.id} />
					{/snippet}
				</Lazy>
			{:else if tab === 'products'}
				<Lazy load={VIEWS.products}>
					{#snippet children(ProductsView)}
						<ProductsView
							projectId={project.id}
							currency={summary.data?.currency ?? 'IDR'}
							bind:adding={addingProduct}
						/>
					{/snippet}
				</Lazy>
			{:else if tab === 'webhooks'}
				<Lazy load={VIEWS.webhooks}>
					{#snippet children(WebhooksView)}
						<WebhooksView
							environmentId={env.id}
							environmentName={env.name}
							production={env.kind === 'production'}
							projectId={project.id}
							projectName={project.name}
						/>
					{/snippet}
				</Lazy>
			{:else if tab === 'provider'}
				<Lazy load={VIEWS.provider}>
					{#snippet children(ConnectionView)}
						<ConnectionView
							owner={{ kind: 'project', id: project.id, name: project.name }}
							mode={summary.data?.mode ?? (env.kind === 'production' ? 'live' : 'test')}
						/>
					{/snippet}
				</Lazy>
			{:else if tab === 'settings'}
				<Lazy load={VIEWS.settings}>
					{#snippet children(SettingsView)}<SettingsView projectId={project.id} />{/snippet}
				</Lazy>
			{:else}
				<OverviewView
					projectId={project.id}
					environmentId={env.id}
					connectionHref={href('provider')}
					paymentsHref={href('payments')}
					onreview={() => {
						paymentStatus = 'awaiting_review';
						void goto(href('payments'));
					}}
				/>
			{/if}
		{/key}
	{/if}
{/if}
