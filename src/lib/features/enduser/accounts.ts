// Accounts of a project and their state (auth parity, "Accounts and people"). The fields marked
// draft are the dashboard's proposal for the contract: the mock sends them, and until the server
// does, the state falls back to what `EndUser` already says (`status`, `email_verified`).
import { shortDate } from '#lib/i18n/format.js';
import { m } from '#lib/paraglide/messages.js';
import type { EndUser } from './api';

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
