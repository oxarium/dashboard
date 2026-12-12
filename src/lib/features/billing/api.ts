// Billing pillar: payments the project's own customers make (PRD: BL-01…BL-11). The platform
// orchestrates; money goes to the customer's Midtrans, Xendit or Stripe account, or their bank.
// Proposed API, not in the contract yet: see #lib/api/preview.
import { preview, type Page } from '#lib/api/preview.js';
import { infiniteQueryOptions, queryOptions } from '@tanstack/svelte-query';

export type Provider = 'manual' | 'midtrans' | 'xendit' | 'stripe';
export const PROVIDERS = ['manual', 'midtrans', 'xendit', 'stripe'] as const;

export type PaymentStatus =
	'pending' | 'awaiting_review' | 'paid' | 'failed' | 'expired' | 'refunded';
export type PaymentMethod = 'qris' | 'virtual_account' | 'ewallet' | 'card' | 'manual_transfer';

export type Connection = {
	/** Where the connection in effect comes from; a project falls back to its workspace. */
	source: 'project' | 'workspace';
	provider: Provider;
	mode: 'live' | 'test';
	status: 'connected' | 'error';
	/** Manual transfer only: the account customers pay into. */
	bank: { name: string; account_number: string; account_holder: string } | null;
	updated_at: string;
};

export type BillingSummary = {
	currency: string;
	connection: Connection | null;
	revenue: { today: number; last_30d: number; previous_30d: number };
	payments: { paid_30d: number; pending: number; failed_30d: number };
	/** Manual transfers with a proof uploaded, waiting for an admin. */
	awaiting_review: number;
	active_subscriptions: number;
	/** Paid amount per day, oldest first (30 values). */
	daily: number[];
};

export type Payment = {
	id: string;
	reference: string;
	status: PaymentStatus;
	amount: number;
	currency: string;
	method: PaymentMethod;
	provider: Provider;
	product_name: string;
	customer_email: string;
	/** Manual transfer: whether the customer uploaded a proof of payment. */
	has_proof: boolean;
	created_at: string;
	paid_at: string | null;
};

export type ProductKind = 'one_time' | 'subscription' | 'top_up';
export const PRODUCT_KINDS = ['one_time', 'subscription', 'top_up'] as const;
export type Product = {
	id: string;
	name: string;
	kind: ProductKind;
	amount: number;
	currency: string;
	interval: 'month' | 'year' | null;
	/** What `hasAccess(user, …)` checks once paid. */
	entitlement: string | null;
	active: boolean;
	created_at: string;
};
/**
 * BL-08: the platform records how long a subscription is paid for and reminds the customer to
 * renew; there is no automatic debit. `ending`: the reminder went out and it is not renewed yet.
 */
export type SubscriptionStatus = 'active' | 'ending' | 'expired' | 'canceled';
export const SUBSCRIPTION_STATUSES = ['active', 'ending', 'expired', 'canceled'] as const;
export type Subscription = {
	id: string;
	status: SubscriptionStatus;
	customer_email: string;
	/** The person in Auth, when the customer signed in. */
	user_id: string | null;
	product_name: string;
	amount: number;
	currency: string;
	interval: 'month' | 'year';
	started_at: string;
	/** Paid up to here; access ends then unless they pay again. */
	current_period_end: string;
	reminder_sent_at: string | null;
	/** How many times it was paid again after the first period. */
	renewals: number;
};

export type NewProduct = Pick<Product, 'name' | 'kind' | 'amount' | 'interval' | 'entitlement'>;

export type DeliveryStatus = 'delivered' | 'retrying' | 'failed';
export type WebhookDelivery = {
	id: string;
	event: 'payment.paid' | 'payment.failed' | 'payment.expired' | 'payment.refunded';
	payment_reference: string;
	status: DeliveryStatus;
	attempts: number;
	response_status: number | null;
	created_at: string;
	next_attempt_at: string | null;
};

export const billingKeys = {
	all: (projectId: string) => ['project', projectId, 'billing'] as const,
	summary: (projectId: string) => ['project', projectId, 'billing', 'summary'] as const,
	payments: (projectId: string, status: PaymentStatus | '') =>
		['project', projectId, 'billing', 'payments', status] as const,
	subscriptions: (projectId: string, status: SubscriptionStatus | '') =>
		['project', projectId, 'billing', 'subscriptions', status] as const,
	products: (projectId: string) => ['project', projectId, 'billing', 'products'] as const,
	deliveries: (projectId: string) => ['project', projectId, 'billing', 'deliveries'] as const
};

export const billingSummaryQuery = (projectId: string) =>
	queryOptions({
		queryKey: billingKeys.summary(projectId),
		queryFn: () => preview.get<BillingSummary>(`/v1/projects/${projectId}/billing`)
	});

export const paymentsQuery = (projectId: string, status: PaymentStatus | '') =>
	infiniteQueryOptions({
		queryKey: billingKeys.payments(projectId, status),
		queryFn: ({ pageParam }) =>
			preview.get<Page<Payment>>(`/v1/projects/${projectId}/payments`, {
				limit: 50,
				cursor: pageParam,
				status
			}),
		initialPageParam: '',
		getNextPageParam: (last) => last.next_cursor ?? undefined
	});

export const subscriptionsQuery = (projectId: string, status: SubscriptionStatus | '') =>
	infiniteQueryOptions({
		queryKey: billingKeys.subscriptions(projectId, status),
		queryFn: ({ pageParam }) =>
			preview.get<Page<Subscription>>(`/v1/projects/${projectId}/subscriptions`, {
				limit: 50,
				cursor: pageParam,
				status
			}),
		initialPageParam: '',
		getNextPageParam: (last) => last.next_cursor ?? undefined
	});

export const productsQuery = (projectId: string) =>
	queryOptions({
		queryKey: billingKeys.products(projectId),
		queryFn: async () =>
			(await preview.get<{ data: Product[] }>(`/v1/projects/${projectId}/products`)).data
	});

export const deliveriesQuery = (projectId: string) =>
	queryOptions({
		queryKey: billingKeys.deliveries(projectId),
		queryFn: async () =>
			(
				await preview.get<{ data: WebhookDelivery[] }>(
					`/v1/projects/${projectId}/webhook-deliveries`
				)
			).data
	});

/** Admin decision on a manual transfer (BL-05). */
export function reviewPayment(
	paymentId: string,
	decision: 'approve' | 'reject',
	note: string
): Promise<Payment> {
	return preview.post(`/v1/payments/${paymentId}/review`, {
		decision,
		...(note.trim() ? { note: note.trim() } : {})
	});
}

export function createProduct(projectId: string, product: NewProduct): Promise<Product> {
	return preview.post(`/v1/projects/${projectId}/products`, product);
}

export function setProductActive(productId: string, active: boolean): Promise<Product> {
	return preview.patch(`/v1/products/${productId}`, { active });
}

export function resendDelivery(deliveryId: string): Promise<WebhookDelivery> {
	return preview.post(`/v1/webhook-deliveries/${deliveryId}/resend`);
}

/**
 * Sets the project's own connection, or removes it (`null`) to follow the workspace again.
 * Credentials are write-only: sent once, never returned (BL-02).
 */
export function setConnection(
	projectId: string,
	connection: {
		provider: Provider;
		mode: 'live' | 'test';
		secret_key?: string;
		bank?: NonNullable<Connection['bank']>;
	} | null
): Promise<BillingSummary> {
	return connection
		? preview.post(`/v1/projects/${projectId}/billing/connection`, connection)
		: preview.delete(`/v1/projects/${projectId}/billing/connection`);
}
