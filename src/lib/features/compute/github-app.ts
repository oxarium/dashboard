import { PUBLIC_API_URL } from '$app/env/public';
import { draftApi, unwrap } from '#lib/api/client.js';
import { toApiError } from '#lib/api/errors.js';
import { queryOptions } from '@tanstack/svelte-query';
import type { GithubApp } from './deploys-api';
import './errors';

export const githubAppKey = ['admin', 'github-app'] as const;

/**
 * Where the operator's form goes. The dashboard may not post a form to github.com (its policy
 * says `form-action 'self'`), so the API answers a hand-off page that carries the manifest there.
 */
export const MANIFEST_ACTION = `${PUBLIC_API_URL}/v1/admin/github/app/manifest`;

/** The instance's GitHub App; `null` until an operator registered one (404). */
export const githubAppQuery = () =>
	queryOptions({
		queryKey: githubAppKey,
		queryFn: async (): Promise<GithubApp | null> => {
			try {
				return await unwrap(draftApi.GET('/v1/admin/github/app'));
			} catch (error) {
				if (toApiError(error).status === 404) return null;
				throw error;
			}
		},
		staleTime: 30_000
	});

/** GitHub sent the operator back with a code; the API exchanges it for the app's credentials. */
export const registerGithubApp = (code: string, state: string): Promise<GithubApp> =>
	unwrap(draftApi.POST('/v1/admin/github/app', { body: { code, state } }));

export const removeGithubApp = (confirmName: string): Promise<unknown> =>
	unwrap(draftApi.DELETE('/v1/admin/github/app', { body: { confirm_name: confirmName } }));
