import { api, draftApi, unwrap } from '#lib/api/client.js';
import { keys } from '#lib/api/keys.js';
import type { Account, TotpEnrollment } from '#lib/api/types.js';
import { queryOptions } from '@tanstack/svelte-query';

export const sessionsQuery = () =>
	queryOptions({
		queryKey: keys.sessions,
		queryFn: async () => (await unwrap(api.GET('/v1/me/sessions'))).data
	});

export function updateProfile(name: string): Promise<Account> {
	return unwrap(api.PATCH('/v1/me', { body: { name } }));
}

export async function changePassword(currentPassword: string, newPassword: string): Promise<void> {
	await unwrap(
		api.POST('/v1/me/password', {
			body: { current_password: currentPassword, new_password: newPassword }
		})
	);
}

export function startTotp(): Promise<TotpEnrollment> {
	return unwrap(api.POST('/v1/me/mfa/totp'));
}

export async function enableTotp(code: string): Promise<string[]> {
	return (await unwrap(api.POST('/v1/me/mfa/totp/enable', { body: { code } }))).recovery_codes;
}

export async function disableTotp(password: string, code: string): Promise<void> {
	await unwrap(api.POST('/v1/me/mfa/totp/disable', { body: { password, code } }));
}

export async function revokeSession(sessionId: string): Promise<void> {
	await unwrap(
		api.DELETE('/v1/me/sessions/{session_id}', { params: { path: { session_id: sessionId } } })
	);
}

/**
 * leaving.md "Account deletion": the email typed exactly. Refused (409) while the account owns a
 * workspace that is not pending deletion or has other members, or is an operator.
 */
export async function deleteAccount(confirmEmail: string): Promise<void> {
	await unwrap(draftApi.DELETE('/v1/me', { body: { confirm_email: confirmEmail } }));
}
