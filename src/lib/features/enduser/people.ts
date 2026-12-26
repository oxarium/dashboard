// The people of a workspace (docs/auth-parity.md, "Accounts and people"): the workspace's users,
// one proven address each, with their accounts in the workspace's projects. Read and changed only
// on the workspace's pages.
import { draftApi, unwrap, unwrapWithStatus } from '#lib/api/client.js';
import type { components } from '#lib/api/schema-draft.js';
import { infiniteQueryOptions, queryOptions } from '@tanstack/svelte-query';
import type { AttributeValue } from './api';

type Schemas = components['schemas'];

export type Person = Schemas['EndUser'];
export type PersonPage = Schemas['EndUserPage'];
export type PersonDetail = Schemas['EndUserDetail'];
export type PersonAccount = PersonDetail['accounts'][number];

export type PersonRef = { workspaceId: string; personId: string };
const path = (ref: PersonRef) => ({ workspace_id: ref.workspaceId, user_id: ref.personId });

export const peopleKeys = {
	all: (workspaceId: string) => ['workspace', workspaceId, 'people'] as const,
	list: (workspaceId: string, search: string) =>
		['workspace', workspaceId, 'people', 'list', search] as const,
	one: (ref: PersonRef) => ['workspace', ref.workspaceId, 'people', 'one', ref.personId] as const
};

export const peopleQuery = (workspaceId: string, search: string) =>
	infiniteQueryOptions({
		queryKey: peopleKeys.list(workspaceId, search),
		queryFn: ({ pageParam }): Promise<PersonPage> =>
			unwrap(
				draftApi.GET('/v1/workspaces/{workspace_id}/users', {
					params: {
						path: { workspace_id: workspaceId },
						query: {
							limit: 50,
							...(pageParam ? { cursor: pageParam } : {}),
							...(search ? { search } : {})
						}
					}
				})
			),
		initialPageParam: '',
		getNextPageParam: (last) => last.next_cursor ?? undefined
	});

export const personQuery = (ref: PersonRef) =>
	queryOptions({
		queryKey: peopleKeys.one(ref),
		queryFn: (): Promise<PersonDetail> =>
			unwrap(
				draftApi.GET('/v1/workspaces/{workspace_id}/users/{user_id}', {
					params: { path: path(ref) }
				})
			)
	});

/**
 * The workspace's ban: every project, its sign-in pages, and projects they join later. A
 * project's own ban of an account stays when this one is lifted, and the other way round.
 */
export async function banPerson(
	ref: PersonRef,
	ban: { reason: string; until: string | null }
): Promise<{ held: boolean }> {
	const { status } = await unwrapWithStatus(
		draftApi.POST('/v1/workspaces/{workspace_id}/users/{user_id}/ban', {
			params: { path: path(ref) },
			body: ban
		})
	);
	return { held: status === 202 };
}

export async function unbanPerson(ref: PersonRef): Promise<{ held: boolean }> {
	const { status } = await unwrapWithStatus(
		draftApi.POST('/v1/workspaces/{workspace_id}/users/{user_id}/unban', {
			params: { path: path(ref) }
		})
	);
	return { held: status === 202 };
}

/** Signs the person out of the workspace's sign-in pages. */
export const signOutPerson = (ref: PersonRef): Promise<unknown> =>
	unwrap(
		draftApi.POST('/v1/workspaces/{workspace_id}/users/{user_id}/sessions/revoke', {
			params: { path: path(ref) }
		})
	);

/** Takes the second step of the sign-in pages, its codes and the passkeys there away. */
export const resetPersonStep = (
	ref: PersonRef,
	keepPassword: boolean
): Promise<{ way_left: boolean }> =>
	unwrap(
		draftApi.POST('/v1/workspaces/{workspace_id}/users/{user_id}/second-step/reset', {
			params: { path: path(ref) },
			body: { keep_password: keepPassword }
		})
	);

/** Sets (or with `null` clears) shared attribute values: every project reads them. */
export const setPersonAttributes = (
	ref: PersonRef,
	values: Record<string, AttributeValue>
): Promise<PersonDetail> =>
	unwrap(
		draftApi.PATCH('/v1/workspaces/{workspace_id}/users/{user_id}/attributes', {
			params: { path: path(ref) },
			body: values
		})
	);

/** Everything stored about the person, as one JSON document (UU PDP). */
export const exportPerson = (ref: PersonRef): Promise<unknown> =>
	unwrap(
		draftApi.GET('/v1/workspaces/{workspace_id}/users/{user_id}/export', {
			params: { path: path(ref) }
		})
	);

/** Deletes the person with every account they have; the API wants the address typed back. */
export const deletePerson = (ref: PersonRef, confirmEmail: string): Promise<unknown> =>
	unwrap(
		draftApi.DELETE('/v1/workspaces/{workspace_id}/users/{user_id}', {
			params: { path: path(ref) },
			body: { confirm_email: confirmEmail }
		})
	);
