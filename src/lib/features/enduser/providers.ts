import { draftApi, unwrap } from '#lib/api/client.js';
import { queryClient } from '#lib/api/query-client.js';
import { queryOptions } from '@tanstack/svelte-query';
import { authKeys, workspaceAuthQuery, type WorkspaceAuth, type WorkspaceAuthUpdate } from './api';

/**
 * The ways into a workspace's sign-in, as one list: the built-in email code and password, the
 * preset providers (Google first) and the workspace's own. All of it lives in one document,
 * `GET`/`PUT /v1/workspaces/{id}/auth` (contract `WorkspaceAuth.providers` → `SignInProvider`,
 * `WorkspaceAuthUpdate.providers` → `SignInProviderUpdate`); newer than the generated draft types.
 */
export type SignInProvider = {
	key: string;
	enabled: boolean;
	client_id: string | null;
	has_client_secret: boolean;
	redirect_uri: string | null;
	apple?: { team_id: string | null; key_id: string | null; has_private_key: boolean };
	microsoft?: { tenant: string | null };
	name?: string;
	kind?: 'oidc' | 'oauth2';
	protocol?: 'oidc' | 'oauth2';
	issuer?: string | null;
	authorization_endpoint?: string | null;
	token_endpoint?: string | null;
	userinfo_endpoint?: string | null;
	scopes?: string[];
	claims?: Record<string, string | null>;
	email_trust?: 'verified' | 'never';
	extra_client_ids?: string[];
	id_token_without_nonce?: boolean;
	app_scopes?: string[];
	app_tokens?: boolean;
};
export type SignInProviderUpdate = {
	key: string;
	enabled?: boolean;
	client_id?: string;
	client_secret?: string;
	apple?: { team_id?: string; key_id?: string; private_key?: string };
	microsoft?: { tenant?: string };
	name?: string;
	kind?: 'oidc' | 'oauth2';
	issuer?: string;
	authorization_endpoint?: string;
	token_endpoint?: string;
	userinfo_endpoint?: string;
	scopes?: string[];
	claims?: {
		sub?: string;
		email?: string;
		email_verified?: string;
		name?: string;
		picture?: string;
	};
	email_trust?: 'verified' | 'never';
	extra_client_ids?: string[];
	id_token_without_nonce?: boolean;
	app_scopes?: string[];
	app_tokens?: boolean;
};
/** `notify_new_device`: sent by the released server, not yet in the contract; off when left out. */
export type AuthDocument = WorkspaceAuth & {
	providers?: SignInProvider[];
	notify_new_device?: boolean;
};
export type AuthDocumentUpdate = WorkspaceAuthUpdate & {
	providers?: SignInProviderUpdate[];
	notify_new_device?: boolean;
};

export type WayKind = 'builtin' | 'preset' | 'custom';
export type Way = {
	/** `email_code`, `password`, a preset's key (`google`, `apple`, …) or `custom-<slug>`. */
	key: string;
	kind: WayKind;
	/** The provider's name; null for the built-in ways, whose names are the console's own. */
	name: string | null;
	enabled: boolean;
	/** Whether everything it needs is saved (always true for the built-in ways). */
	configured: boolean;
	client_id: string | null;
	has_client_secret: boolean;
	/** Apple signs its client secret: the team and the key that signs it. */
	team_id: string | null;
	key_id: string | null;
	/** A custom provider's issuer (OpenID Connect discovery). */
	issuer: string | null;
	/** What to give the provider as the callback; null while sign-in is off. */
	redirect_uri: string | null;
	/** `oidc`: the provider signs ID tokens, which a native app can send (`signInWithIdToken`). */
	protocol: 'oidc' | 'oauth2' | null;
	/** Client ids of the iOS and Android apps whose ID tokens are accepted (oidc only). */
	extra_client_ids: string[];
	/** Accept an ID token without a nonce, as some native sign-in libraries send (oidc only). */
	id_token_without_nonce: boolean;
	/** Scopes an app may ask for on top of the sign-in ones. */
	app_scopes: string[];
	/** Whether an app gets the provider's own tokens with the session. */
	app_tokens: boolean;
};
export type WayUpdate = {
	enabled?: boolean;
	client_id?: string;
	/** Write-only; Apple's is the private key that signs its secret. */
	client_secret?: string;
	team_id?: string;
	key_id?: string;
	extra_client_ids?: string[];
	id_token_without_nonce?: boolean;
	app_scopes?: string[];
	app_tokens?: boolean;
};
export type NewProvider = {
	name: string;
	issuer: string;
	client_id: string;
	client_secret: string;
};

/** The most each list may hold (contract `SignInProviderUpdate`). */
export const APP_LIMITS = { client_ids: 10, scopes: 20, length: 200 } as const;

/** The preset providers, in the order the console lists them. */
export const PRESETS = [
	['google', 'Google'],
	['apple', 'Apple'],
	['github', 'GitHub'],
	['microsoft', 'Microsoft'],
	['facebook', 'Facebook'],
	['discord', 'Discord'],
	['x', 'X'],
	['linkedin', 'LinkedIn']
] as const;
/** The presets that sign ID tokens (contract `SignInProvider.protocol`). */
const OIDC_PRESETS = new Set(['google', 'apple', 'microsoft', 'linkedin']);

/** Whether native apps can sign in with this way's ID tokens. */
export const takesIdTokens = (way: Way): boolean => way.protocol === 'oidc';

/** The providers as the document holds them; an older server sends Google in its own fields. */
function providersOf(auth: AuthDocument): SignInProvider[] {
	if (auth.providers) return auth.providers;
	return [
		{
			key: 'google',
			enabled: auth.methods.google,
			client_id: auth.google.client_id,
			has_client_secret: auth.google.has_client_secret,
			redirect_uri: auth.google.redirect_uri
		}
	];
}

function wayOf(key: string, kind: WayKind, name: string, p?: SignInProvider): Way {
	const apple = key === 'apple';
	const secret = apple ? (p?.apple?.has_private_key ?? false) : (p?.has_client_secret ?? false);
	const teamId = p?.apple?.team_id ?? null;
	const keyId = p?.apple?.key_id ?? null;
	const protocol =
		p?.protocol ??
		(kind === 'custom' ? (p?.kind ?? null) : OIDC_PRESETS.has(key) ? 'oidc' : 'oauth2');
	return {
		key,
		kind,
		name,
		enabled: p?.enabled ?? false,
		configured: Boolean(p?.client_id) && secret && (!apple || (Boolean(teamId) && Boolean(keyId))),
		client_id: p?.client_id ?? null,
		has_client_secret: secret,
		team_id: teamId,
		key_id: keyId,
		issuer: p?.issuer ?? null,
		redirect_uri: p?.redirect_uri ?? null,
		protocol,
		extra_client_ids: p?.extra_client_ids ?? [],
		id_token_without_nonce: p?.id_token_without_nonce ?? false,
		app_scopes: p?.app_scopes ?? [],
		app_tokens: p?.app_tokens ?? false
	};
}

/** Every way in, in the console's order: built-in, presets (set up or not), the workspace's own. */
export function waysOf(auth: AuthDocument): Way[] {
	const providers = providersOf(auth);
	const builtin = (['email_code', 'password'] as const).map((key): Way => ({
		...wayOf(key, 'builtin', key),
		name: null,
		enabled: auth.methods[key],
		configured: true,
		protocol: null
	}));
	const presets = PRESETS.map(([key, name]) =>
		wayOf(
			key,
			'preset',
			name,
			providers.find((p) => p.key === key)
		)
	);
	const custom = providers
		.filter((p) => p.key.startsWith('custom-'))
		.map((p) => wayOf(p.key, 'custom', p.name ?? p.key, p));
	return [...builtin, ...presets, ...custom];
}

/** A stored provider as the PUT takes it back unchanged: no secret, so the stored one stays. */
function entryOf(p: SignInProvider): SignInProviderUpdate {
	const text = (value: string | null | undefined) => value ?? undefined;
	const claims = p.claims
		? Object.fromEntries(Object.entries(p.claims).filter(([, v]) => typeof v === 'string'))
		: undefined;
	return {
		key: p.key,
		enabled: p.enabled,
		...(p.client_id ? { client_id: p.client_id } : {}),
		...(p.apple ? { apple: { team_id: text(p.apple.team_id), key_id: text(p.apple.key_id) } } : {}),
		...(p.microsoft?.tenant ? { microsoft: { tenant: p.microsoft.tenant } } : {}),
		...(p.key.startsWith('custom-')
			? {
					name: p.name,
					kind: p.kind,
					issuer: text(p.issuer),
					authorization_endpoint: text(p.authorization_endpoint),
					token_endpoint: text(p.token_endpoint),
					userinfo_endpoint: text(p.userinfo_endpoint),
					scopes: p.scopes,
					claims,
					email_trust: p.email_trust
				}
			: {}),
		extra_client_ids: p.extra_client_ids ?? [],
		id_token_without_nonce: p.id_token_without_nonce ?? false,
		app_scopes: p.app_scopes ?? [],
		app_tokens: p.app_tokens ?? false
	};
}

/**
 * The whole document as the PUT takes it back: a field left out returns to its default and a
 * provider left out is removed, so everything is sent again; only the write-only secrets are
 * kept when left out. Google's entry and `google`/`methods.google` are one setting: with a list
 * of providers only the entry goes.
 */
export function documentOf(auth: AuthDocument): AuthDocumentUpdate {
	const { sender } = auth;
	const port = ([465, 587, 2525] as const).find((option) => option === sender.smtp_port);
	const listed = auth.providers !== undefined;
	return {
		enabled: auth.enabled,
		custom_domain: auth.custom_domain?.hostname ?? null,
		signup: auth.signup,
		...(auth.notify_new_device !== undefined ? { notify_new_device: auth.notify_new_device } : {}),
		methods: listed
			? { email_code: auth.methods.email_code, password: auth.methods.password }
			: auth.methods,
		...(!listed && auth.google.client_id ? { google: { client_id: auth.google.client_id } } : {}),
		...(listed ? { providers: auth.providers!.map(entryOf) } : {}),
		sender:
			sender.source === 'workspace' && sender.from && sender.smtp_host && port
				? {
						from: sender.from,
						smtp_host: sender.smtp_host,
						smtp_port: port,
						...(sender.smtp_username ? { smtp_username: sender.smtp_username } : {})
					}
				: null
	};
}

/** The document with one way changed; every other way, the sender and sign-up stay as they were. */
export function withWay(
	doc: AuthDocumentUpdate,
	key: string,
	update: WayUpdate
): AuthDocumentUpdate {
	if (key === 'email_code' || key === 'password')
		return update.enabled === undefined
			? doc
			: { ...doc, methods: { ...doc.methods, [key]: update.enabled } };
	if (!doc.providers) {
		// An older server: Google in its own fields, no other provider.
		if (key !== 'google') return doc;
		return {
			...doc,
			methods: {
				...doc.methods,
				...(update.enabled !== undefined ? { google: update.enabled } : {})
			},
			google: {
				client_id: update.client_id ?? doc.google?.client_id,
				...(update.client_secret ? { client_secret: update.client_secret } : {})
			}
		};
	}
	const before = doc.providers.find((p) => p.key === key) ?? { key, enabled: false };
	const { client_secret, team_id, key_id, ...rest } = update;
	const next: SignInProviderUpdate = { ...before, ...rest };
	if (key === 'apple') {
		next.apple = {
			...before.apple,
			...(team_id !== undefined ? { team_id } : {}),
			...(key_id !== undefined ? { key_id } : {}),
			...(client_secret ? { private_key: client_secret } : {})
		};
	} else if (client_secret) {
		next.client_secret = client_secret;
	}
	const listed = doc.providers.some((p) => p.key === key);
	return {
		...doc,
		providers: listed
			? doc.providers.map((p) => (p.key === key ? next : p))
			: [...doc.providers, next]
	};
}

/** The document with a workspace's own OpenID Connect provider added (standard claims). */
export function withProvider(doc: AuthDocumentUpdate, provider: NewProvider): AuthDocumentUpdate {
	const slug =
		provider.name
			.toLowerCase()
			.replace(/[^a-z0-9]+/g, '-')
			.replace(/^-|-$/g, '')
			.slice(0, 30)
			.replace(/-$/, '') || 'oidc';
	const taken = new Set((doc.providers ?? []).map((p) => p.key));
	let key = `custom-${slug}`;
	for (let n = 2; taken.has(key); n++) key = `custom-${slug.slice(0, 27)}-${n}`;
	return {
		...doc,
		providers: [
			...(doc.providers ?? []),
			{
				key,
				enabled: true,
				name: provider.name,
				kind: 'oidc',
				issuer: provider.issuer,
				client_id: provider.client_id,
				client_secret: provider.client_secret,
				scopes: ['openid', 'email', 'profile'],
				claims: {
					sub: '/sub',
					email: '/email',
					email_verified: '/email_verified',
					name: '/name',
					picture: '/picture'
				},
				email_trust: 'verified'
			}
		]
	};
}

export const withoutProvider = (doc: AuthDocumentUpdate, key: string): AuthDocumentUpdate => ({
	...doc,
	providers: (doc.providers ?? []).filter((p) => p.key !== key)
});

/**
 * The one way to change the workspace's sign-in: read the document fresh, change it, and send all
 * of it back (`documentOf`). The ways in, the Google client, the sender and sign-up all use it.
 */
export async function changeWorkspaceAuth(
	workspaceId: string,
	edit: (doc: AuthDocumentUpdate) => AuthDocumentUpdate
): Promise<AuthDocument> {
	const params = { params: { path: { workspace_id: workspaceId } } };
	const fresh = (await unwrap(
		draftApi.GET('/v1/workspaces/{workspace_id}/auth', params)
	)) as AuthDocument;
	const next = (await unwrap(
		draftApi.PUT('/v1/workspaces/{workspace_id}/auth', {
			...params,
			body: edit(documentOf(fresh))
		})
	)) as AuthDocument;
	queryClient.setQueryData(authKeys.workspace(workspaceId), next);
	// Every project of the workspace shows what changed here.
	void queryClient.invalidateQueries({
		predicate: (query) => query.queryKey[0] === 'project' && query.queryKey[2] === 'auth'
	});
	return next;
}

/** The ways in, read from the workspace's sign-in document (one query, one cache). */
export const waysQuery = (workspaceId: string) =>
	queryOptions({ ...workspaceAuthQuery(workspaceId), select: (auth) => waysOf(auth) });

export const updateWay = (workspaceId: string, key: string, update: WayUpdate) =>
	changeWorkspaceAuth(workspaceId, (doc) => withWay(doc, key, update));
export const addProvider = (workspaceId: string, provider: NewProvider) =>
	changeWorkspaceAuth(workspaceId, (doc) => withProvider(doc, provider));
export const removeProvider = (workspaceId: string, key: string) =>
	changeWorkspaceAuth(workspaceId, (doc) => withoutProvider(doc, key));
