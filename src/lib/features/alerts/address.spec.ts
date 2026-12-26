import { describe, expect, it } from 'vitest';
import { m } from '#lib/paraglide/messages.js';
import { addressProblem } from './address';

describe('addressProblem', () => {
	it('takes what each service gives out', () => {
		for (const url of [
			'https://discord.com/api/webhooks/123456789/a-Token_x',
			' https://discordapp.com/api/webhooks/123456789/aToken ',
			'https://ptb.discord.com/api/v10/webhooks/123456789/aToken?thread_id=7'
		])
			expect(addressProblem('discord', url), url).toBeUndefined();
		expect(addressProblem('slack', 'https://hooks.slack.com/services/T0/B0/x')).toBeUndefined();
		expect(addressProblem('slack', 'https://chat.example.com/hooks/x')).toBeUndefined();
		expect(addressProblem('webhook', 'https://example.com')).toBeUndefined();
	});

	it('says what is wrong before the server is asked', () => {
		for (const url of ['', 'hooks.slack.com/x', 'http://example.com/x', 'javascript:alert(1)'])
			expect(addressProblem('webhook', url), url).toBe(m.webhook_url_invalid());
		for (const url of [
			'https://discord.com/channels/1/2',
			'https://discord.gg/abc',
			'https://discord.com.example.com/api/webhooks/1/x'
		])
			expect(addressProblem('discord', url), url).toBe(m.alert_channel_url_discord());
	});
});
