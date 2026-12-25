// Whose end users cannot sign in now (auth.md "Readiness"): for the operators of a self-hosted
// server. A server from before this answers 404, and the console says nothing about it.
import { draftApi, unwrap } from '#lib/api/client.js';
import type { components } from '#lib/api/schema-draft.js';
import type { SignInUnavailableReason } from '#lib/features/enduser/api.js';
import { queryOptions } from '@tanstack/svelte-query';
import { instanceKeys } from './backups';

export type InstanceSignIn = components['schemas']['InstanceSignIn'];

export const signInQuery = () =>
	queryOptions({
		queryKey: instanceKeys.signIn,
		queryFn: () => unwrap(draftApi.GET('/v1/instance/sign-in')),
		// It begins and ends without anybody at the console: a page left open follows it.
		refetchInterval: 30_000
	});

/** What to do about it in a shell of the server; `oxarium-install status` names the same. */
export const SIGN_IN_COMMAND: Record<SignInUnavailableReason, string> = {
	router: 'sudo systemctl restart oxarium-node',
	refused: 'sudo journalctl -u oxarium-backend',
	database: 'sudo journalctl -u oxarium-node'
};
