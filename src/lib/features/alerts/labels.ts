import type { ApiError } from '#lib/api/errors.js';
import { waitText } from '#lib/api/wait.js';
import type { StatusView } from '#lib/features/fleet/status.js';
import { m } from '#lib/paraglide/messages.js';
import { hasAddress } from './address';
import type { Alert, AlertChannel, AlertChannelType, AlertRuleName, RuleGroup } from './api';

export const RULE: Record<AlertRuleName, () => string> = {
	deploy_failed: m.alert_rule_deploy_failed,
	error_spike: m.alert_rule_error_spike,
	crash_loop: m.alert_rule_crash_loop,
	cron_failed: m.alert_rule_cron_failed,
	database_failed: m.alert_rule_database_failed,
	app_backup_late: m.alert_rule_app_backup_late,
	app_backup_damaged: m.alert_rule_app_backup_damaged,
	server_disk_low: m.alert_rule_server_disk_low,
	sign_in_unavailable: m.alert_rule_sign_in_unavailable,
	webhook_failing: m.alert_rule_webhook_failing,
	payment_connection_error: m.alert_rule_payment_connection_error,
	domain_certificate: m.alert_rule_domain_certificate,
	ledger_integrity_failed: m.alert_rule_ledger_integrity_failed,
	credit_low: m.alert_rule_credit_low
};

/** In the words of the menu. */
export const RULE_GROUP: Record<RuleGroup, () => string> = {
	compute: m.nav_compute,
	infrastructure: m.nav_group_infrastructure,
	payments: m.nav_payments
};

export const CHANNEL_TYPE: Record<AlertChannelType, () => string> = {
	email: m.field_email,
	telegram: m.alert_channel_telegram,
	discord: m.alert_channel_discord,
	slack: m.alert_channel_slack,
	webhook: m.alert_channel_webhook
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
	if (hasAddress(channel)) {
		const type = CHANNEL_TYPE[channel.type]();
		return channel.url_hint ? m.alert_channel_at({ type, address: channel.url_hint }) : type;
	}
	if (channel.type === 'telegram')
		return channel.chat_title
			? m.alert_channel_telegram_chat({ chat: channel.chat_title })
			: m.alert_channel_telegram();
	return channel.addresses?.length ? channel.addresses.join(', ') : m.alert_channel_owners();
}

/** What went wrong with the last message, as long as none has arrived since. */
export function channelProblem(channel: AlertChannel): string | undefined {
	if (!channel.last_error) return undefined;
	const status = String(channel.last_error.status ?? '');
	switch (channel.last_error.code) {
		case 'gone':
			return channel.type === 'telegram' ? m.alert_problem_gone_chat() : m.alert_problem_gone();
		case 'refused':
			return m.alert_problem_refused({ status });
		case 'busy':
			return m.alert_problem_busy({ status });
		case 'not_public':
			return m.alert_problem_not_public();
		case 'no_sender':
			return m.alert_problem_no_sender();
		default:
			return m.alert_problem_no_answer();
	}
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
