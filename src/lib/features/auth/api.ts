import { api, draftApi, unwrap } from '#lib/api/client.js';
import { keys } from '#lib/api/keys.js';
import type { LoginResponse, Workspace } from '#lib/api/types.js';
import { queryOptions } from '@tanstack/svelte-query';
import { PUBLIC_API_URL } from '$app/env/public';
import type { components } from '#lib/api/schema.js';

export type SetupInput = components['schemas']['SetupRequest'];

export function setup(input: SetupInput) {
	return unwrap(api.POST('/v1/auth/setup', { body: input }));
}

export function login(email: string, password: string): Promise<LoginResponse> {
	return unwrap(api.POST('/v1/auth/login', { body: { email, password } }));
}

export function loginMfa(ticket: string, code: string): Promise<LoginResponse> {
	return unwrap(api.POST('/v1/auth/login/mfa', { body: { mfa_ticket: ticket, code } }));
}

// ---- The cloud edition (auth.md "Console accounts in the cloud edition"), typed by the draft.

export type SignInMethod = 'password' | 'github' | 'google' | 'email_link';
export type OAuthProvider = 'github' | 'google';

/**
 * Where a "Continue with …" link leads: the API sends the browser to the provider and back to
 * `returnTo` signed in (or to `/login/mfa`, or to `/login#error=`).
 */
export const oauthStartUrl = (provider: OAuthProvider, returnTo: string) =>
	`${PUBLIC_API_URL}/v1/auth/oauth/${provider}/start?return_to=${encodeURIComponent(returnTo)}`;

/** Mails a sign-in link. The answer is the same whether or not the account exists. */
export async function requestEmailLink(email: string, returnTo: string): Promise<void> {
	await unwrap(draftApi.POST('/v1/auth/email-link', { body: { email, return_to: returnTo } }));
}

/** Signs in (and signs up) with the token of a mailed link: once, within 15 minutes. */
export function verifyEmailLink(token: string) {
	return unwrap(draftApi.POST('/v1/auth/email-link/verify', { body: { token } }));
}

/** A sign-in link's lifetime, for the "check your email" line (auth.md). */
export const EMAIL_LINK_MINUTES = 15;

export async function logout(): Promise<void> {
	await unwrap(api.POST('/v1/auth/logout'));
}

export const invitationQuery = (token: string) =>
	queryOptions({
		queryKey: keys.invitationPreview(token),
		queryFn: () => unwrap(api.GET('/v1/invitations/{token}', { params: { path: { token } } })),
		retry: false,
		staleTime: Infinity
	});

export function acceptInvitation(
	token: string,
	account?: { name: string; password: string }
): Promise<Workspace> {
	return unwrap(
		api.POST('/v1/invitations/{token}/accept', {
			params: { path: { token } },
			...(account ? { body: account } : {})
		})
	);
}
