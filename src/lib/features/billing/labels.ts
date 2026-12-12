import type { StatusView } from '#lib/features/fleet/status.js';
import { money } from '#lib/i18n/format.js';
import { m } from '#lib/paraglide/messages.js';
import type { WebhookDeliveryStatus } from '#lib/features/webhooks/api.js';
import type {
	PaymentDetail,
	PaymentMethod,
	PaymentStatus,
	Product,
	ProductKind,
	Provider,
	SubscriptionStatus
} from './api';

export const PROVIDER: Record<Provider, () => string> = {
	manual: m.billing_provider_manual,
	midtrans: m.billing_provider_midtrans,
	xendit: m.billing_provider_xendit,
	stripe: m.billing_provider_stripe
};

export const METHOD: Record<PaymentMethod, () => string> = {
	qris: m.billing_method_qris,
	virtual_account: m.billing_method_virtual_account,
	ewallet: m.billing_method_ewallet,
	card: m.billing_method_card,
	manual_transfer: m.billing_method_manual_transfer
};

export const PAYMENT_STATUSES = [
	'awaiting_review',
	'pending',
	'paid',
	'failed',
	'expired',
	'refunded',
	'partially_refunded'
] as const satisfies readonly PaymentStatus[];

const PAYMENT: Record<PaymentStatus, () => StatusView> = {
	pending: () => ({ tone: 'neutral', label: m.billing_status_pending() }),
	awaiting_review: () => ({ tone: 'warning', label: m.billing_status_awaiting_review() }),
	paid: () => ({ tone: 'success', label: m.billing_status_paid() }),
	failed: () => ({ tone: 'danger', label: m.billing_status_failed() }),
	expired: () => ({ tone: 'idle', label: m.billing_status_expired() }),
	refunded: () => ({ tone: 'neutral', label: m.billing_status_refunded() }),
	partially_refunded: () => ({
		tone: 'neutral',
		label: m.billing_status_partially_refunded()
	})
};
export const paymentStatusView = (status: PaymentStatus): StatusView => PAYMENT[status]();

const DELIVERY: Record<WebhookDeliveryStatus, () => StatusView> = {
	delivered: () => ({ tone: 'success', label: m.billing_delivery_delivered() }),
	retrying: () => ({ tone: 'progress', label: m.billing_delivery_retrying() }),
	failed: () => ({ tone: 'danger', label: m.billing_delivery_failed() })
};
export const deliveryStatusView = (status: WebhookDeliveryStatus): StatusView => DELIVERY[status]();

const SUBSCRIPTION: Record<SubscriptionStatus, () => StatusView> = {
	active: () => ({ tone: 'success', label: m.billing_sub_active() }),
	ending: () => ({ tone: 'warning', label: m.billing_sub_ending() }),
	expired: () => ({ tone: 'idle', label: m.billing_sub_expired() }),
	canceled: () => ({ tone: 'neutral', label: m.billing_sub_canceled() })
};
export const subscriptionStatusView = (status: SubscriptionStatus): StatusView =>
	SUBSCRIPTION[status]();

export const KIND: Record<ProductKind, () => string> = {
	one_time: m.billing_kind_one_time,
	subscription: m.billing_kind_subscription,
	top_up: m.billing_kind_top_up
};

/** "Rp 99.000 / month" for a subscription, the plain price otherwise. */
export function priceLabel(product: {
	amount: number | null;
	currency: string;
	interval: Product['interval'];
	top_up?: Product['top_up'];
}): string {
	// A top-up with a range has no one price: the customer chooses within it.
	if (product.amount === null)
		return m.billing_product_range({
			min: money(product.top_up?.min_amount ?? 0, product.currency),
			max: money(product.top_up?.max_amount ?? 0, product.currency)
		});
	const price = money(product.amount, product.currency);
	if (product.interval === 'month') return m.billing_per_month({ price });
	if (product.interval === 'year') return m.billing_per_year({ price });
	return price;
}

/** The secrets a provider is configured with, by the name the API takes them under. */
export const CREDENTIAL: Record<string, () => string> = {
	server_key: m.billing_credential_server_key,
	secret_key: m.billing_credential_secret_key,
	callback_token: m.billing_credential_callback_token,
	api_key: m.billing_credential_api_key,
	webhook_secret: m.billing_credential_webhook_secret
};

/** Who said what a payment's state is. */
export const EVENT_SOURCE: Record<PaymentDetail['events'][number]['source'], () => string> = {
	checkout: m.billing_source_checkout,
	notification: m.billing_source_notification,
	reconciliation: m.billing_source_reconciliation,
	review: m.billing_source_review,
	admin: m.billing_source_admin
};

/** The smallest amount a product may cost (the API's rule, in the currency's main unit). */
export const MIN_AMOUNT = 1000;

/** "99.000" or "99000" typed by a person → 99000; anything else → null. */
export function parseAmount(text: string): number | null {
	const digits = text.trim().replace(/[.,\s]/g, '');
	if (!/^\d{1,12}$/.test(digits)) return null;
	return Number(digits);
}

/** The last `count` days as ISO dates, oldest first, ending today: the x-axis of a daily series. */
export function lastDays(count: number, now: number = Date.now()): string[] {
	const day = 24 * 60 * 60 * 1000;
	return Array.from({ length: count }, (_, i) =>
		new Date(now - (count - 1 - i) * day).toISOString()
	);
}
