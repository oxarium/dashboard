import { m } from '#lib/paraglide/messages.js';
import type { AlertChannel, AlertChannelType } from './api';

/** The channels that are one address: a secret, so it is typed here and never shown again. */
export type AddressType = Exclude<AlertChannelType, 'email' | 'telegram'>;

export const hasAddress = (
	channel: AlertChannel
): channel is AlertChannel & { type: AddressType } =>
	channel.type !== 'email' && channel.type !== 'telegram';

export const ADDRESS_EXAMPLE: Record<AddressType, string> = {
	discord: 'https://discord.com/api/webhooks/…',
	slack: 'https://hooks.slack.com/services/…',
	webhook: 'https://example.com/alerts'
};

const DISCORD_HOST = /^(?:(?:ptb|canary)\.)?discord(?:app)?\.com$/;
const DISCORD_PATH = /^\/api\/(?:v\d+\/)?webhooks\/\d+\/[\w-]+\/?$/;

/** What is wrong with an address as typed, before the server is asked. */
export function addressProblem(type: AddressType, typed: string): string | undefined {
	const address = typed.trim();
	if (!URL.canParse(address)) return m.webhook_url_invalid();
	const { protocol, hostname, pathname } = new URL(address);
	if (protocol !== 'https:') return m.webhook_url_invalid();
	if (type === 'discord' && !(DISCORD_HOST.test(hostname) && DISCORD_PATH.test(pathname)))
		return m.alert_channel_url_discord();
	return undefined;
}
