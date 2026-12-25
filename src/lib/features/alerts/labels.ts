import type { ApiError } from '#lib/api/errors.js';
import { waitText } from '#lib/api/wait.js';
import type { StatusView } from '#lib/features/fleet/status.js';
import { m } from '#lib/paraglide/messages.js';
import type { Alert, AlertChannel, AlertRuleName } from './api';

export const RULE: Record<AlertRuleName, () => string> = {
	deploy_failed: m.alert_rule_deploy_failed,
	error_spike: m.alert_rule_error_spike,
	crash_loop: m.alert_rule_crash_loop,
	database_failed: m.alert_rule_database_failed,
	sign_in_unavailable: m.alert_rule_sign_in_unavailable,
	webhook_failing: m.alert_rule_webhook_failing,
	payment_connection_error: m.alert_rule_payment_connection_error,
	domain_certificate: m.alert_rule_domain_certificate,
	ledger_integrity_failed: m.alert_rule_ledger_integrity_failed,
	credit_low: m.alert_rule_credit_low
};

export const alertStatusView = (alert: Pick<Alert, 'status'>): StatusView =>
	alert.status === 'firing'
		? { tone: 'danger', label: m.alert_firing() }
		: { tone: 'neutral', label: m.alert_resolved() };

/** A channel that is off says only that; one waiting for its chat or address waits for you. */
export function channelStatusView(channel: AlertChannel): StatusView {
	if (!channel.enabled) return { tone: 'idle', label: m.alert_channel_off() };
	if (channel.status === 'pending') return { tone: 'warning', label: m.alert_channel_pending() };
	if (channel.status === 'failing') return { tone: 'danger', label: m.alert_channel_failing() };
	return { tone: 'success', label: m.alert_channel_active() };
}

/** Where a channel sends: the addresses, the chat, or the people who run the workspace. */
export function channelTarget(channel: AlertChannel): string {
	if (channel.type === 'telegram')
		return channel.chat_title
			? m.alert_channel_telegram_chat({ chat: channel.chat_title })
			: m.alert_channel_telegram();
	return channel.addresses?.length ? channel.addresses.join(', ') : m.alert_channel_owners();
}

/**
 * A workspace may make the installation send only so many messages at once (confirmations and
 * tests). That is a pace, not a fault: say when to try again.
 */
export function tooManyMessages(error: ApiError): string {
	return error.retryAfterS === undefined
		? m.alert_rate_limited_soon()
		: m.alert_rate_limited({ wait: waitText(error.retryAfterS) });
}
