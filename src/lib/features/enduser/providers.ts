import { proposalApi, unwrap } from '#lib/api/client.js';
import { queryOptions } from '@tanstack/svelte-query';

/**
 * The ways into a workspace's sign-in, as one list: the built-in email code and password, the
 * preset providers (Google first) and the workspace's own OpenID Connect providers. Proposed for
 * the contract; until a draft has them only the development mock answers.
 */
export type WayKind = 'builtin' | 'preset' | 'custom';
export type Way = {
	/** `email_code`, `password`, a preset's key (`google`, `apple`, …) or `custom:<slug>`. */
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
	/** Projects that turned this way off for themselves. */
	off_in: { id: string; name: string }[];
	/**
	 * `oidc`: the provider signs ID tokens, which a native app can send (`signInWithIdToken`).
	 * The contract calls a custom record's protocol `kind`; here `kind` is already the way's.
	 */
	protocol?: 'oidc' | 'oauth2' | null;
	/** Client ids of the iOS and Android apps whose ID tokens are accepted (oidc only). */
	extra_client_ids?: string[];
	/** Accept an ID token without a nonce, as some native sign-in libraries send (oidc only). */
	id_token_without_nonce?: boolean;
	/** Scopes an app may ask for on top of the sign-in ones. */
	app_scopes?: string[];
	/** Whether an app gets the provider's own tokens with the session. */
	app_tokens?: boolean;
};
export type WayUpdate = {
	enabled?: boolean;
	client_id?: string;
	/** Write-only; Apple's is the private key that signs its secret. */
	client_secret?: string;
	team_id?: string;
	key_id?: string;
	name?: string;
	issuer?: string;
	extra_client_ids?: string[];
	id_token_without_nonce?: boolean;
	app_scopes?: string[];
	app_tokens?: boolean;
};

/** The most each list may hold (contract `SignInProviderUpdate`). */
export const APP_LIMITS = { client_ids: 10, scopes: 20, length: 200 } as const;

/** Whether native apps can sign in with this way's ID tokens. */
export const takesIdTokens = (way: Way): boolean => way.protocol === 'oidc';

export const wayKeys = {
	all: (workspaceId: string) => ['workspace', workspaceId, 'auth-providers'] as const
};

const path = (workspaceId: string, key?: string) => ({
	params: { path: { workspace_id: workspaceId, ...(key ? { key } : {}) } }
});

export const waysQuery = (workspaceId: string) =>
	queryOptions({
		queryKey: wayKeys.all(workspaceId),
		queryFn: async () =>
			(
				(await unwrap(
					proposalApi.GET('/v1/workspaces/{workspace_id}/auth/providers', path(workspaceId))
				)) as { data: Way[] }
			).data
	});

export const updateWay = async (workspaceId: string, key: string, body: WayUpdate) =>
	(await unwrap(
		proposalApi.PUT('/v1/workspaces/{workspace_id}/auth/providers/{key}', {
			...path(workspaceId, key),
			body
		})
	)) as Way;

export const addProvider = async (
	workspaceId: string,
	body: Required<Pick<WayUpdate, 'name' | 'issuer' | 'client_id' | 'client_secret'>>
) =>
	(await unwrap(
		proposalApi.POST('/v1/workspaces/{workspace_id}/auth/providers', {
			...path(workspaceId),
			body
		})
	)) as Way;

export const removeProvider = (workspaceId: string, key: string) =>
	unwrap(
		proposalApi.DELETE('/v1/workspaces/{workspace_id}/auth/providers/{key}', path(workspaceId, key))
	);
