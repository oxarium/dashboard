import { describe, expect, it } from 'vitest';
import {
	documentOf,
	waysOf,
	withoutProvider,
	withProvider,
	withWay,
	type AuthDocument
} from './providers';

/** A workspace's document as the released server sends it: Google first, then the others by key. */
const AUTH: AuthDocument = {
	workspace_id: 'ws_1',
	enabled: true,
	slug: 'site',
	issuer: 'https://site.auth.example.com',
	login_url: 'https://site.auth.example.com',
	custom_domain: null,
	signup: 'invite_only',
	methods: { google: true, email_code: true, password: false },
	google: {
		client_id: 'g-client',
		has_client_secret: true,
		redirect_uri: 'https://site.auth.example.com/signin/google/callback'
	},
	sender: {
		source: 'workspace',
		from: 'Site <hello@site.example.com>',
		smtp_host: 'smtp.example.com',
		smtp_port: 587,
		smtp_username: 'hello',
		has_smtp_password: true
	},
	users: { total: 3, new_7d: 1, active_7d: 2, banned: 0 },
	state: 'ready',
	state_reason: null,
	notify_new_device: true,
	providers: [
		{
			key: 'google',
			enabled: true,
			client_id: 'g-client',
			has_client_secret: true,
			redirect_uri: null,
			extra_client_ids: ['ios-client'],
			id_token_without_nonce: true,
			app_scopes: [],
			app_tokens: false
		},
		{
			key: 'apple',
			enabled: true,
			client_id: 'com.site.web',
			has_client_secret: false,
			redirect_uri: null,
			apple: { team_id: 'TEAM123456', key_id: 'KEY1234567', has_private_key: true }
		},
		{
			key: 'custom-acme',
			enabled: true,
			client_id: 'acme-client',
			has_client_secret: true,
			redirect_uri: null,
			name: 'Acme ID',
			kind: 'oidc',
			issuer: 'https://id.acme.example',
			authorization_endpoint: null,
			token_endpoint: null,
			userinfo_endpoint: null,
			scopes: ['openid', 'email'],
			claims: { sub: '/sub', email: '/email', email_verified: null, name: null, picture: null },
			email_trust: 'never'
		},
		{
			key: 'github',
			enabled: false,
			client_id: 'gh-client',
			has_client_secret: true,
			redirect_uri: null
		}
	]
};

const others = (doc: ReturnType<typeof documentOf>, key: string) =>
	doc.providers?.filter((p) => p.key !== key);

describe('documentOf', () => {
	const doc = documentOf(AUTH);

	it('sends every provider back without a secret, so the stored ones are kept', () => {
		expect(doc.providers?.map((p) => p.key)).toEqual(['google', 'apple', 'custom-acme', 'github']);
		expect(doc.providers?.some((p) => 'client_secret' in p)).toBe(false);
		expect(doc.providers?.find((p) => p.key === 'apple')?.apple).toEqual({
			team_id: 'TEAM123456',
			key_id: 'KEY1234567'
		});
		expect(doc.providers?.find((p) => p.key === 'custom-acme')).toMatchObject({
			name: 'Acme ID',
			kind: 'oidc',
			issuer: 'https://id.acme.example',
			scopes: ['openid', 'email'],
			claims: { sub: '/sub', email: '/email' },
			email_trust: 'never'
		});
	});

	it('writes Google once: its entry, not `google` or `methods.google`', () => {
		expect(doc.google).toBeUndefined();
		expect(doc.methods).toEqual({ email_code: true, password: false });
	});

	it('keeps sign-up, the sender and the new-device mail, without the password', () => {
		expect(doc).toMatchObject({
			enabled: true,
			signup: 'invite_only',
			notify_new_device: true,
			custom_domain: null,
			sender: {
				from: 'Site <hello@site.example.com>',
				smtp_host: 'smtp.example.com',
				smtp_port: 587,
				smtp_username: 'hello'
			}
		});
		expect(doc.sender && 'smtp_password' in doc.sender).toBe(false);
	});

	it('sends no sender while the instance sends the mail', () => {
		expect(
			documentOf({ ...AUTH, sender: { ...AUTH.sender, source: 'instance' } }).sender
		).toBeNull();
	});
});

describe('withWay', () => {
	const doc = documentOf(AUTH);

	it('changes one provider and leaves the others, the sender and the methods as they were', () => {
		const next = withWay(doc, 'github', { enabled: true, client_secret: 'new' });
		expect(next.providers?.find((p) => p.key === 'github')).toMatchObject({
			enabled: true,
			client_id: 'gh-client',
			client_secret: 'new'
		});
		expect(others(next, 'github')).toEqual(others(doc, 'github'));
		expect(next.sender).toEqual(doc.sender);
		expect(next.methods).toEqual(doc.methods);
		expect(next.signup).toBe(doc.signup);
	});

	it("sends Apple's private key as the key, not as a client secret", () => {
		const next = withWay(doc, 'apple', { client_secret: 'PEM', key_id: 'KEY7654321' });
		const apple = next.providers?.find((p) => p.key === 'apple');
		expect(apple?.client_secret).toBeUndefined();
		expect(apple?.apple).toEqual({
			team_id: 'TEAM123456',
			key_id: 'KEY7654321',
			private_key: 'PEM'
		});
	});

	it('adds a preset that was never set up, at the end', () => {
		const next = withWay(doc, 'discord', { enabled: true, client_id: 'd', client_secret: 's' });
		expect(next.providers?.at(-1)).toMatchObject({ key: 'discord', enabled: true, client_id: 'd' });
		expect(next.providers?.slice(0, -1)).toEqual(doc.providers);
	});

	it('turns a built-in way off in the methods only', () => {
		const next = withWay(doc, 'email_code', { enabled: false });
		expect(next.methods).toEqual({ email_code: false, password: false });
		expect(next.providers).toEqual(doc.providers);
	});
});

describe('withProvider and withoutProvider', () => {
	const doc = documentOf(AUTH);

	it('adds a workspace provider with a key the server takes, keeping the rest', () => {
		const next = withProvider(doc, {
			name: 'Acme ID',
			issuer: 'https://login.acme.example',
			client_id: 'c',
			client_secret: 's'
		});
		const added = next.providers?.at(-1);
		// `custom-acme-id` is free; a name already used gets a number.
		expect(added?.key).toBe('custom-acme-id');
		expect(added).toMatchObject({ kind: 'oidc', enabled: true, client_secret: 's' });
		expect(added?.scopes).toContain('openid');
		expect(next.providers?.slice(0, -1)).toEqual(doc.providers);
		expect(
			withProvider(next, {
				name: 'Acme ID',
				issuer: 'https://x.example',
				client_id: 'c',
				client_secret: 's'
			}).providers?.at(-1)?.key
		).toBe('custom-acme-id-2');
	});

	it('removes one provider by leaving it out, and only that one', () => {
		const next = withoutProvider(doc, 'custom-acme');
		expect(next.providers?.map((p) => p.key)).toEqual(['google', 'apple', 'github']);
		expect(next.sender).toEqual(doc.sender);
	});
});

describe('waysOf', () => {
	it('lists the built-in ways, every preset and the workspace own, in order', () => {
		const ways = waysOf(AUTH);
		expect(ways.map((w) => w.key)).toEqual([
			'email_code',
			'password',
			'google',
			'apple',
			'github',
			'microsoft',
			'facebook',
			'discord',
			'x',
			'linkedin',
			'custom-acme'
		]);
		const by = (key: string) => ways.find((w) => w.key === key)!;
		expect(by('apple')).toMatchObject({
			configured: true,
			has_client_secret: true,
			protocol: 'oidc'
		});
		expect(by('github')).toMatchObject({ enabled: false, configured: true, protocol: 'oauth2' });
		expect(by('microsoft')).toMatchObject({ enabled: false, configured: false });
		expect(by('custom-acme')).toMatchObject({ kind: 'custom', name: 'Acme ID', protocol: 'oidc' });
	});

	it('reads Google from its own fields on a server without the list', () => {
		const { providers: _, ...older } = AUTH;
		const google = waysOf(older).find((w) => w.key === 'google');
		expect(google).toMatchObject({ enabled: true, client_id: 'g-client', configured: true });
		expect(documentOf(older)).toMatchObject({
			methods: { google: true, email_code: true, password: false },
			google: { client_id: 'g-client' }
		});
	});
});
