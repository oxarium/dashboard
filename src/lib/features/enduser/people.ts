// The people of a workspace (auth parity, "Accounts and people"): one proven address each, with
// the accounts it has in the workspace's projects. Read and changed only on the workspace's
// pages. Proposed calls: the development mock answers them until the contract has them.
import { proposalApi, unwrap } from '#lib/api/client.js';
import { infiniteQueryOptions, queryOptions } from '@tanstack/svelte-query';
import type { Account } from './accounts';

export type Person = {
	id: string;
	name: string | null;
	email: string;
	/** The projects it has an account in, by name. */
	projects: { id: string; name: string }[];
	created_at: string;
	last_seen_at: string | null;
};

export type PersonPage = { data: Person[]; next_cursor: string | null; total?: number };

/** One of the person's accounts, with the project it is in. */
export type PersonAccount = Account & { project_id: string; project_name: string };

export type PersonDetail = Person & { accounts: PersonAccount[] };

export const peopleKeys = {
	all: (workspaceId: string) => ['workspace', workspaceId, 'people'] as const,
	list: (workspaceId: string, search: string) =>
		['workspace', workspaceId, 'people', 'list', search] as const,
	one: (workspaceId: string, personId: string) =>
		['workspace', workspaceId, 'people', 'one', personId] as const
};

const BASE = '/v1/workspaces/{workspace_id}/people';

export const peopleQuery = (workspaceId: string, search: string) =>
	infiniteQueryOptions({
		queryKey: peopleKeys.list(workspaceId, search),
		queryFn: async ({ pageParam }) =>
			(await unwrap(
				proposalApi.GET(BASE, {
					params: {
						path: { workspace_id: workspaceId },
						query: { limit: 50, cursor: pageParam || undefined, search: search || undefined }
					}
				})
			)) as PersonPage,
		initialPageParam: '',
		getNextPageParam: (last) => last.next_cursor ?? undefined
	});

export type PersonRef = { workspaceId: string; personId: string };
const path = (ref: PersonRef) => ({ workspace_id: ref.workspaceId, person_id: ref.personId });

export const personQuery = (ref: PersonRef) =>
	queryOptions({
		queryKey: peopleKeys.one(ref.workspaceId, ref.personId),
		queryFn: async () =>
			(await unwrap(
				proposalApi.GET(`${BASE}/{person_id}`, { params: { path: path(ref) } })
			)) as PersonDetail
	});

/** Bans every account of the person, in every project; `until` null: until it is lifted. */
export const banPerson = (ref: PersonRef, ban: { reason: string; until: string | null }) =>
	unwrap(proposalApi.POST(`${BASE}/{person_id}/ban`, { params: { path: path(ref) }, body: ban }));

export const unbanPerson = (ref: PersonRef) =>
	unwrap(proposalApi.POST(`${BASE}/{person_id}/unban`, { params: { path: path(ref) } }));

/** Deletes the person with every account they have; `confirm` is their address. */
export const deletePerson = (ref: PersonRef, confirm: string) =>
	unwrap(
		proposalApi.DELETE(`${BASE}/{person_id}`, { params: { path: path(ref) }, body: { confirm } })
	);
