// Ledger (PRD: LG-01…LG-07): balances the workspace keeps for its users, in a unit of its own
// choosing (credits, points, IDR). Closed loop: nothing here moves real money.
// Typed by the iteration 6 contract draft.
import '#lib/features/billing/errors.js';
import { draftApi, unwrap } from '#lib/api/client.js';
import type { components } from '#lib/api/schema-draft.js';
import { infiniteQueryOptions, queryOptions } from '@tanstack/svelte-query';

type S = components['schemas'];
export type Ledger = S['Ledger'];
export type NewLedger = S['NewLedger'];
/** `email` is null once the person was erased (the contract says string; the server sends null). */
export type LedgerBalance = Omit<S['LedgerBalance'], 'email'> & { email: string | null };
export type LedgerEntry = S['LedgerEntry'];

/** `^[a-z][a-z0-9_]{0,29}$`, unique in the workspace. */
export const LEDGER_NAME = /^[a-z][a-z0-9_]{0,29}$/;
export const MAX_LEDGERS = 20;

export const ledgerKeys = {
	all: (workspaceId: string) => ['workspace', workspaceId, 'ledgers'] as const,
	list: (workspaceId: string) => ['workspace', workspaceId, 'ledgers', 'list'] as const,
	balances: (workspaceId: string, ledger: string) =>
		['workspace', workspaceId, 'ledgers', ledger, 'balances'] as const,
	entries: (workspaceId: string, ledger: string, userId?: string) =>
		['workspace', workspaceId, 'ledgers', ledger, 'entries', userId ?? 'all'] as const
};

export const ledgersQuery = (workspaceId: string) =>
	queryOptions({
		queryKey: ledgerKeys.list(workspaceId),
		queryFn: async () =>
			(
				await unwrap(
					draftApi.GET('/v1/workspaces/{workspace_id}/ledgers', {
						params: { path: { workspace_id: workspaceId } }
					})
				)
			).data
	});

export const createLedger = (workspaceId: string, ledger: NewLedger) =>
	unwrap(
		draftApi.POST('/v1/workspaces/{workspace_id}/ledgers', {
			params: { path: { workspace_id: workspaceId } },
			body: ledger
		})
	);

/** The floor and who may credit can change; unit, scale and scope cannot. */
export const updateLedger = (
	workspaceId: string,
	ledger: string,
	change: { allow_negative?: boolean; min_balance?: number; credit_by?: Ledger['credit_by'] }
) =>
	unwrap(
		draftApi.PATCH('/v1/workspaces/{workspace_id}/ledgers/{ledger}', {
			params: { path: { workspace_id: workspaceId, ledger } },
			body: change
		})
	);

/** Only a ledger without entries can go. */
export const deleteLedger = (workspaceId: string, ledger: string) =>
	unwrap(
		draftApi.DELETE('/v1/workspaces/{workspace_id}/ledgers/{ledger}', {
			params: { path: { workspace_id: workspaceId, ledger } }
		})
	);

export const balancesQuery = (workspaceId: string, ledger: string) =>
	infiniteQueryOptions({
		queryKey: ledgerKeys.balances(workspaceId, ledger),
		queryFn: ({ pageParam }) =>
			unwrap(
				draftApi.GET('/v1/workspaces/{workspace_id}/ledgers/{ledger}/balances', {
					params: {
						path: { workspace_id: workspaceId, ledger },
						query: { limit: 50, ...(pageParam ? { cursor: pageParam } : {}) }
					}
				})
			),
		initialPageParam: '',
		getNextPageParam: (last) => last.next_cursor ?? undefined
	});

/**
 * One person's balance in every ledger, in one request (one Workspace DB round trip): ledger
 * name to balance. A ledger they have no account in is absent, which means 0.
 */
export const userBalancesQuery = (workspaceId: string, userId: string) =>
	queryOptions({
		queryKey: [...ledgerKeys.all(workspaceId), 'user', userId] as const,
		queryFn: async () => {
			const { data } = await unwrap(
				draftApi.GET('/v1/workspaces/{workspace_id}/users/{user_id}/balances', {
					params: { path: { workspace_id: workspaceId, user_id: userId } }
				})
			);
			return new Map(data.map((row) => [row.ledger, row.balance]));
		}
	});

export const entriesQuery = (workspaceId: string, ledger: string, userId?: string) =>
	infiniteQueryOptions({
		queryKey: ledgerKeys.entries(workspaceId, ledger, userId),
		queryFn: ({ pageParam }) =>
			unwrap(
				draftApi.GET('/v1/workspaces/{workspace_id}/ledgers/{ledger}/entries', {
					params: {
						path: { workspace_id: workspaceId, ledger },
						query: {
							limit: 50,
							...(userId ? { user_id: userId } : {}),
							...(pageParam ? { cursor: pageParam } : {})
						}
					}
				})
			),
		initialPageParam: '',
		getNextPageParam: (last) => last.next_cursor ?? undefined
	});

/**
 * Credits or debits one person by hand. `key` makes a repeat of the same request harmless:
 * the caller keeps it for as long as the same adjustment is being submitted.
 */
export const adjustBalance = (
	workspaceId: string,
	ledger: string,
	key: string,
	adjustment: { user_id: string; direction: 'credit' | 'debit'; amount: number; reason: string }
) =>
	unwrap(
		draftApi.POST('/v1/workspaces/{workspace_id}/ledgers/{ledger}/adjust', {
			params: {
				path: { workspace_id: workspaceId, ledger },
				header: { 'Idempotency-Key': key }
			},
			body: adjustment
		})
	);
