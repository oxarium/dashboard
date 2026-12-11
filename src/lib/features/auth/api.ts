import { api, unwrap } from '#lib/api/client.js';
import { keys } from '#lib/api/keys.js';
import type { LoginResponse, Workspace } from '#lib/api/types.js';
import { queryOptions } from '@tanstack/svelte-query';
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
