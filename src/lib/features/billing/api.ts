// Billing pillar: payments the project's own customers make (PRD: BL-01…BL-11). The platform
// orchestrates; money goes to the customer's Midtrans, Xendit or Stripe account, or their bank.
// Typed by the iteration 6 contract draft (`draftApi`).
import { draftApi, unwrap, unwrapWithStatus } from '#lib/api/client.js';
import type { components } from '#lib/api/schema-draft.js';
import { infiniteQueryOptions, queryOptions } from '@tanstack/svelte-query';

type S = components['schemas'];
export type Provider = S['PaymentProvider'];
export type PaymentMode = S['PaymentMode'];
export type PaymentMethod = S['PaymentMethod'];
export type PaymentStatus = S['PaymentStatus'];
export type Connection = S['PaymentConnection'];
export type ConnectionInput = S['PaymentConnectionInput'];
export type ConnectionList = S['PaymentConnectionList'];
export type BankAccount = S['BankAccount'];
export type BillingSummary = S['BillingSummary'];
export type BillingSettings = S['BillingSettings'];
export type BillingSettingsUpdate = S['BillingSettingsUpdate'];
export type Payment = S['Payment'];
export type PaymentDetail = S['PaymentDetail'];
export type ProductKind = S['ProductKind'];
export type Product = S['Product'];
export type NewProduct = S['NewProduct'];
export type ProductUpdate = S['ProductUpdate'];
export type SubscriptionStatus = S['SubscriptionStatus'];
export type Subscription = S['Subscription'];

export const PROVIDERS = ['manual', 'midtrans', 'xendit', 'stripe'] as const satisfies Provider[];
export const PRODUCT_KINDS = [
	'one_time',
	'subscription',
	'top_up'
] as const satisfies ProductKind[];
export const SUBSCRIPTION_STATUSES = [
	'active',
	'ending',
	'expired',
	'canceled'
] as const satisfies SubscriptionStatus[];

/** What each provider serves at checkout, and the secrets it is configured with (write-only). */
export const PROVIDER_SPEC: Record<
	Provider,
	{ methods: PaymentMethod[]; credentials: { name: string; optional?: boolean }[] }
> = {
	manual: { methods: ['manual_transfer'], credentials: [] },
	midtrans: {
		methods: ['qris', 'virtual_account', 'ewallet'],
		credentials: [{ name: 'server_key' }]
	},
	xendit: {
		methods: ['qris', 'virtual_account', 'ewallet'],
		credentials: [{ name: 'secret_key' }, { name: 'callback_token' }]
	},
	stripe: {
		methods: ['card'],
		credentials: [{ name: 'api_key' }, { name: 'webhook_secret', optional: true }]
	}
};

/** `^[a-z][a-z0-9_]{0,39}$`: a product's key and an entitlement's name. */
export const BILLING_NAME = /^[a-z][a-z0-9_]{0,39}$/;

export type PaymentFilters = { status: PaymentStatus | ''; search: string };

/** Whose connections: a project's own, or the defaults of its workspace. */
export type BillingOwner = { kind: 'project' | 'workspace'; id: string; name: string };

export const billingKeys = {
	all: (projectId: string) => ['project', projectId, 'billing'] as const,
	workspace: (workspaceId: string) => ['workspace', workspaceId, 'billing'] as const,
	ownerConnections: (owner: BillingOwner) =>
		[owner.kind, owner.id, 'billing', 'connections'] as const,
	summary: (projectId: string, environmentId?: string) =>
		['project', projectId, 'billing', 'summary', environmentId ?? 'production'] as const,
	connections: (projectId: string) => ['project', projectId, 'billing', 'connections'] as const,
	settings: (projectId: string) => ['project', projectId, 'billing', 'settings'] as const,
	payments: (projectId: string, environmentId: string, filters: PaymentFilters) =>
		['project', projectId, 'billing', 'payments', environmentId, filters] as const,
	payment: (projectId: string, paymentId: string) =>
		['project', projectId, 'billing', 'payment', paymentId] as const,
	subscriptions: (projectId: string, environmentId: string, status: SubscriptionStatus | '') =>
		['project', projectId, 'billing', 'subscriptions', environmentId, status] as const,
	products: (projectId: string) => ['project', projectId, 'billing', 'products'] as const
};

// ---------------------------------------------------------------- summary and settings

/** Numbers of one environment; without one, the production environment's. */
export const billingSummaryQuery = (projectId: string, environmentId?: string) =>
	queryOptions({
		queryKey: billingKeys.summary(projectId, environmentId),
		queryFn: () =>
			unwrap(
				draftApi.GET('/v1/projects/{project_id}/billing', {
					params: {
						path: { project_id: projectId },
						query: environmentId ? { environment_id: environmentId } : {}
					}
				})
			)
	});

export const billingSettingsQuery = (projectId: string) =>
	queryOptions({
		queryKey: billingKeys.settings(projectId),
		queryFn: () =>
			unwrap(
				draftApi.GET('/v1/projects/{project_id}/billing/settings', {
					params: { path: { project_id: projectId } }
				})
			)
	});

export const updateBillingSettings = (projectId: string, change: BillingSettingsUpdate) =>
	unwrap(
		draftApi.PATCH('/v1/projects/{project_id}/billing/settings', {
			params: { path: { project_id: projectId } },
			body: change
		})
	);

// ---------------------------------------------------------------- connections

/** The project's own connections, and per mode and method the one a checkout would use. */
export const connectionsQuery = (owner: BillingOwner) =>
	queryOptions({
		queryKey: billingKeys.ownerConnections(owner),
		queryFn: () =>
			unwrap(
				owner.kind === 'workspace'
					? draftApi.GET('/v1/workspaces/{workspace_id}/billing/connections', {
							params: { path: { workspace_id: owner.id } }
						})
					: draftApi.GET('/v1/projects/{project_id}/billing/connections', {
							params: { path: { project_id: owner.id } }
						})
			)
	});

/** Revenue of every project of the workspace, per currency and per project (BL-11). */
export const workspaceBillingQuery = (workspaceId: string) =>
	queryOptions({
		queryKey: [...billingKeys.workspace(workspaceId), 'summary'] as const,
		queryFn: () =>
			unwrap(
				draftApi.GET('/v1/workspaces/{workspace_id}/billing', {
					params: { path: { workspace_id: workspaceId } }
				})
			),
		staleTime: 60_000
	});

/**
 * Configures the owner's connection for a provider and mode. Credentials are checked with
 * the provider, stored sealed and never returned (BL-02); left out, the stored ones stay.
 */
export const putConnection = (
	owner: BillingOwner,
	provider: Provider,
	mode: PaymentMode,
	input: ConnectionInput
) =>
	unwrapWithStatus(
		owner.kind === 'workspace'
			? draftApi.PUT('/v1/workspaces/{workspace_id}/billing/connections/{provider}/{mode}', {
					params: { path: { workspace_id: owner.id, provider, mode } },
					body: input
				})
			: draftApi.PUT('/v1/projects/{project_id}/billing/connections/{provider}/{mode}', {
					params: { path: { project_id: owner.id, provider, mode } },
					body: input
				})
	);

export const deleteConnection = (owner: BillingOwner, provider: Provider, mode: PaymentMode) =>
	unwrap(
		owner.kind === 'workspace'
			? draftApi.DELETE('/v1/workspaces/{workspace_id}/billing/connections/{provider}/{mode}', {
					params: { path: { workspace_id: owner.id, provider, mode } }
				})
			: draftApi.DELETE('/v1/projects/{project_id}/billing/connections/{provider}/{mode}', {
					params: { path: { project_id: owner.id, provider, mode } }
				})
	);

// ---------------------------------------------------------------- products

export const productsQuery = (projectId: string) =>
	queryOptions({
		queryKey: billingKeys.products(projectId),
		queryFn: async () =>
			(
				await unwrap(
					draftApi.GET('/v1/projects/{project_id}/products', {
						params: { path: { project_id: projectId } }
					})
				)
			).data
	});

export const createProduct = (projectId: string, product: NewProduct) =>
	unwrapWithStatus(
		draftApi.POST('/v1/projects/{project_id}/products', {
			params: { path: { project_id: projectId } },
			body: product
		})
	);

/** A change of price makes a new price version; payments keep the one they were made with. */
export const updateProduct = (productId: string, change: ProductUpdate) =>
	unwrapWithStatus(
		draftApi.PATCH('/v1/products/{product_id}', {
			params: { path: { product_id: productId } },
			body: change
		})
	);

/** Deletes the product, or archives it when it has payments. */
export const deleteProduct = (productId: string) =>
	unwrap(
		draftApi.DELETE('/v1/products/{product_id}', { params: { path: { product_id: productId } } })
	);

// ---------------------------------------------------------------- payments

export const paymentsQuery = (projectId: string, environmentId: string, filters: PaymentFilters) =>
	infiniteQueryOptions({
		queryKey: billingKeys.payments(projectId, environmentId, filters),
		queryFn: ({ pageParam }) =>
			unwrap(
				draftApi.GET('/v1/projects/{project_id}/payments', {
					params: {
						path: { project_id: projectId },
						query: {
							limit: 50,
							environment_id: environmentId,
							...(filters.status ? { status: filters.status } : {}),
							...(filters.search ? { search: filters.search } : {}),
							...(pageParam ? { cursor: pageParam } : {})
						}
					}
				})
			),
		initialPageParam: '',
		getNextPageParam: (last) => last.next_cursor ?? undefined
	});

/** One payment with what the provider said about it and what the project's backend was told. */
export const paymentQuery = (projectId: string, paymentId: string) =>
	queryOptions({
		queryKey: billingKeys.payment(projectId, paymentId),
		queryFn: () =>
			unwrap(
				draftApi.GET('/v1/projects/{project_id}/payments/{payment_id}', {
					params: { path: { project_id: projectId, payment_id: paymentId } }
				})
			)
	});

/** Admin decision on a manual transfer (BL-05). */
export const reviewPayment = (
	projectId: string,
	paymentId: string,
	decision: 'approve' | 'reject',
	note: string
) =>
	unwrap(
		draftApi.POST('/v1/projects/{project_id}/payments/{payment_id}/review', {
			params: { path: { project_id: projectId, payment_id: paymentId } },
			body: { decision, ...(note.trim() ? { note: note.trim() } : {}) }
		})
	);

/** Records a refund made outside the platform (at the provider, or by bank transfer). */
export const markRefunded = (
	projectId: string,
	paymentId: string,
	amount: number,
	reason: string
) =>
	unwrap(
		draftApi.POST('/v1/projects/{project_id}/payments/{payment_id}/mark-refunded', {
			params: { path: { project_id: projectId, payment_id: paymentId } },
			body: { amount, reason }
		})
	);

/** A link to the customer's uploaded proof, valid for five minutes. */
export const proofLink = (projectId: string, paymentId: string) =>
	unwrap(
		draftApi.GET('/v1/projects/{project_id}/payments/{payment_id}/proof', {
			params: { path: { project_id: projectId, payment_id: paymentId } }
		})
	);

// ---------------------------------------------------------------- subscriptions

export const subscriptionsQuery = (
	projectId: string,
	environmentId: string,
	status: SubscriptionStatus | ''
) =>
	infiniteQueryOptions({
		queryKey: billingKeys.subscriptions(projectId, environmentId, status),
		queryFn: ({ pageParam }) =>
			unwrap(
				draftApi.GET('/v1/projects/{project_id}/subscriptions', {
					params: {
						path: { project_id: projectId },
						query: {
							limit: 50,
							environment_id: environmentId,
							...(status ? { status } : {}),
							...(pageParam ? { cursor: pageParam } : {})
						}
					}
				})
			),
		initialPageParam: '',
		getNextPageParam: (last) => last.next_cursor ?? undefined
	});

/** Stops renewal reminders; access stays until the paid period ends. */
export const cancelSubscription = (projectId: string, subscriptionId: string) =>
	unwrap(
		draftApi.POST('/v1/projects/{project_id}/subscriptions/{subscription_id}/cancel', {
			params: { path: { project_id: projectId, subscription_id: subscriptionId } }
		})
	);

// ---------------------------------------------------------------- entitlements

export type Entitlement = S['Entitlement'];

export const entitlementsKey = (projectId: string, userId: string, environmentId?: string) =>
	['project', projectId, 'billing', 'entitlements', userId, environmentId ?? 'production'] as const;

/** What a person has access to in this project, whatever gave it to them (BL-09). */
export const entitlementsQuery = (projectId: string, userId: string, environmentId?: string) =>
	queryOptions({
		queryKey: entitlementsKey(projectId, userId, environmentId),
		queryFn: async () =>
			(
				await unwrap(
					draftApi.GET('/v1/projects/{project_id}/users/{user_id}/entitlements', {
						params: {
							path: { project_id: projectId, user_id: userId },
							query: environmentId ? { environment_id: environmentId } : {}
						}
					})
				)
			).data
	});

/** Grants or revokes by hand; the reason is kept in the audit log. Answers the new list. */
export const changeEntitlement = (
	projectId: string,
	userId: string,
	change: {
		entitlement: string;
		action: 'grant' | 'revoke';
		reason: string;
		expires_at?: string | null;
		environment_id?: string;
	}
) =>
	unwrapWithStatus(
		draftApi.POST('/v1/projects/{project_id}/users/{user_id}/entitlements', {
			params: { path: { project_id: projectId, user_id: userId } },
			body: change
		})
	);
