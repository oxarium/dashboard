// Accounts of a project and their state (auth parity, "Accounts and people"). The fields marked
// draft are the dashboard's proposal for the contract: the mock sends them, and until the server
// does, the state falls back to what `EndUser` already says (`status`, `email_verified`).
import { proposalApi, unwrap, unwrapWithStatus } from '#lib/api/client.js';
import { shortDate } from '#lib/i18n/format.js';
import { m } from '#lib/paraglide/messages.js';
import type { EndUser, EndUserDetail } from './api';
import { METHOD } from './labels';

export type AccountState = 'confirmed' | 'unconfirmed' | 'anonymous' | 'banned';
export const ACCOUNT_STATES = ['confirmed', 'unconfirmed', 'anonymous', 'banned'] as const;

/** An account as the list gives it, with the draft fields. */
export type Account = Omit<EndUser, 'email'> & {
	/** null for an anonymous account (draft). */
	email: string | null;
	/** Signed in without an address (draft). */
	anonymous?: boolean;
	/** When a ban ends; null or missing while banned = until it is lifted (draft). */
	banned_until?: string | null;
};

export function accountState(account: Account): AccountState {
	if (account.status === 'banned') return 'banned';
	if (account.anonymous || account.email === null) return 'anonymous';
	return account.email_verified ? 'confirmed' : 'unconfirmed';
}

const LABEL: Record<AccountState, () => string> = {
	confirmed: m.enduser_state_confirmed,
	unconfirmed: m.enduser_state_unconfirmed,
	anonymous: m.enduser_state_anonymous,
	banned: m.enduser_status_banned
};

/** The state in words; a ban says until when. */
export function stateLabel(account: Account): string {
	const state = accountState(account);
	if (state === 'banned' && account.banned_until)
		return m.enduser_state_banned_until({ date: shortDate(account.banned_until) });
	return LABEL[state]();
}

export const stateName = (state: AccountState | ''): string =>
	state === '' ? m.enduser_filter_all() : LABEL[state]();

/** Moss is well, amber waits for the person, red is shut, grey has nothing to wait for. */
export const STATE_DOT: Record<AccountState, string> = {
	confirmed: 'text-moss',
	unconfirmed: 'text-amber',
	anonymous: 'text-gray-9',
	banned: 'text-red'
};

/** What a row shows as the account's name: the person's name, the address, or "no address". */
export const accountName = (account: Account): string =>
	account.name ?? account.email ?? m.enduser_no_address();

// ------------------------------------------------------------ one account (drafts)

/** Who set a way in: the person, an admin in the console, an import, or the project's key. */
export type WaySetBy = 'person' | 'admin' | 'import' | 'key';

/** One way to sign in to the account: a password, a provider, mailed codes, a passkey. */
export type WayIn = {
	/** `password`, `email_code`, `passkey`, or a provider's key (`google`, `github`, `custom-…`). */
	kind: string;
	/** The address at the provider, or the passkey's name. */
	detail: string | null;
	set_by: WaySetBy;
	created_at: string;
	last_used_at: string | null;
};

export type AccountSession = {
	id: string;
	browser: string;
	os: string;
	created_at: string;
	last_active_at: string;
};

/**
 * What happened to the account, newest first. `password_ended`: the password ended because the
 * address's owner proved it (`via` a provider or a mailed code) and nobody had vouched for it.
 */
export type AccountEvent = {
	id: string;
	kind: 'password_ended' | 'address_confirmed' | 'way_added' | 'banned' | 'unbanned' | 'owned';
	at: string;
	/** `way_added`: which way in. */
	way?: string;
	/** `password_ended`: how the address was proved. */
	via?: string;
	/** `owned`: the person's name or address. */
	name?: string;
};

/** The person an account belongs to, on the workspace's pages. */
export type AccountPerson = { id: string; name: string | null; email: string };

export type AccountDetail = Omit<EndUserDetail, 'email'> & {
	email: string | null;
	anonymous?: boolean;
	banned_until?: string | null;
	ways_in?: WayIn[];
	session_list?: AccountSession[];
	events?: AccountEvent[];
	person?: AccountPerson | null;
	user_metadata?: Record<string, unknown>;
	app_metadata?: Record<string, unknown>;
};

const PROVIDER: Record<string, string> = {
	apple: 'Apple',
	github: 'GitHub',
	microsoft: 'Microsoft',
	facebook: 'Facebook',
	discord: 'Discord',
	x: 'X',
	linkedin: 'LinkedIn'
};

/** A way in by its name: "Kata sandi", "Google", "Passkey", a custom provider's key. */
export function wayLabel(kind: string): string {
	if (kind in METHOD) return METHOD[kind as keyof typeof METHOD]();
	if (kind === 'passkey') return m.acct_way_passkey();
	return PROVIDER[kind] ?? kind;
}

export const SET_BY: Record<WaySetBy, () => string> = {
	person: m.acct_set_by_person,
	admin: m.acct_set_by_admin,
	import: m.acct_set_by_import,
	key: m.acct_set_by_key
};

/** One event in plain words. */
export function eventText(event: AccountEvent): string {
	switch (event.kind) {
		case 'password_ended':
			return m.acct_event_password_ended({ via: wayLabel(event.via ?? 'email_code') });
		case 'address_confirmed':
			return m.acct_event_address_confirmed();
		case 'way_added':
			return m.acct_event_way_added({ way: wayLabel(event.way ?? '') });
		case 'banned':
			return m.acct_event_banned();
		case 'unbanned':
			return m.acct_event_unbanned();
		case 'owned':
			return m.acct_event_owned({ name: event.name ?? '' });
	}
}

// What a project's admin does to an account acts in that project only (auth parity: the place
// decides). Proposed calls: the mock answers them until the contract has them.

export type AccountRef = { projectId: string; userId: string };
const path = (ref: AccountRef) => ({ project_id: ref.projectId, user_id: ref.userId });
const BASE = '/v1/projects/{project_id}/users/{user_id}';

/** `until`: when the ban ends, null until it is lifted. `held`: waits for an admin (202). */
export async function banAccount(
	ref: AccountRef,
	ban: { reason: string; until: string | null }
): Promise<{ held: boolean }> {
	const { status } = await unwrapWithStatus(
		proposalApi.POST(`${BASE}/ban`, { params: { path: path(ref) }, body: ban })
	);
	return { held: status === 202 };
}

export async function unbanAccount(ref: AccountRef): Promise<{ held: boolean }> {
	const { status } = await unwrapWithStatus(
		proposalApi.POST(`${BASE}/unban`, { params: { path: path(ref) } })
	);
	return { held: status === 202 };
}

/** Deletes the account from its project; `confirm` is its address (or id, without one). */
export const deleteAccount = (ref: AccountRef, confirm: string): Promise<unknown> =>
	unwrap(proposalApi.DELETE(BASE, { params: { path: path(ref) }, body: { confirm } }));

/** Ends one session, or every one without `sessionId`. */
export const endSessions = (ref: AccountRef, sessionId?: string): Promise<unknown> =>
	unwrap(
		sessionId
			? proposalApi.DELETE(`${BASE}/sessions/{session_id}`, {
					params: { path: { ...path(ref), session_id: sessionId } }
				})
			: proposalApi.DELETE(`${BASE}/sessions`, { params: { path: path(ref) } })
	);

/** Mails the account's address a link to set a new password. */
export const sendPasswordLink = (ref: AccountRef): Promise<unknown> =>
	unwrap(proposalApi.POST(`${BASE}/password-link`, { params: { path: path(ref) } }));
