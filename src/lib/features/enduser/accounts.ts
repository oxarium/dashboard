// Accounts of a project (auth.md "Control-plane API", docs/auth-parity.md "Accounts and people").
// What a project's page does stays in that project: every call here is addressed under it.
import { draftApi, unwrap, unwrapWithStatus } from '#lib/api/client.js';
import type { components } from '#lib/api/schema-draft.js';
import { dayTime, shortDate } from '#lib/i18n/format.js';
import { m } from '#lib/paraglide/messages.js';
import { infiniteQueryOptions, queryOptions } from '@tanstack/svelte-query';
import type { AttributeValue } from './api';
import { METHOD } from './labels';

type Schemas = components['schemas'];

export type Account = Schemas['EndUserAccount'];
export type AccountDetail = Schemas['EndUserAccountDetail'];
export type AccountPage = Schemas['EndUserAccountPage'];
export type AccountState = Schemas['EndUserAccountStatus'];
export type EndUserBan = Schemas['EndUserBan'];
export type WayIn = Schemas['EndUserWayIn'];
export type AccountSession = Schemas['EndUserSession'];
/** A second step that is set up: an authenticator app, or the recovery codes. */
export type SecondStep = Schemas['EndUserFactor'];
export type AccountEvent = Schemas['EndUserEvent'];

export const ACCOUNT_STATES = ['active', 'unconfirmed', 'anonymous', 'banned'] as const;

const LABEL: Record<AccountState, () => string> = {
	active: m.enduser_state_confirmed,
	unconfirmed: m.enduser_state_unconfirmed,
	anonymous: m.enduser_state_anonymous,
	banned: m.enduser_status_banned
};

/** A ban in words: where, and until when. */
export function banLabel(ban: EndUserBan): string {
	if (ban.everywhere)
		return ban.until
			? m.enduser_state_banned_everywhere_until({ date: shortDate(ban.until) })
			: m.enduser_state_banned_everywhere();
	return ban.until ? m.enduser_state_banned_until({ date: shortDate(ban.until) }) : LABEL.banned();
}

/** Whether an invitation waits for the person, and whether its link still works. */
export function invitationOf(
	account: { status: AccountState; invitation?: Account['invitation'] },
	now = Date.now()
): 'waiting' | 'expired' | null {
	if (account.status !== 'unconfirmed' || !account.invitation) return null;
	return Date.parse(account.invitation.expires_at) > now ? 'waiting' : 'expired';
}

/** The state in words; a ban says where and until when, an invitation whether it still works. */
export function stateLabel(
	account: Pick<Account, 'status' | 'ban'> & { invitation?: Account['invitation'] }
): string {
	if (account.status === 'banned' && account.ban) return banLabel(account.ban);
	const invitation = invitationOf(account);
	if (invitation === 'waiting') return m.enduser_state_invited();
	if (invitation === 'expired') return m.enduser_state_invitation_expired();
	return LABEL[account.status]();
}

export const stateName = (state: AccountState | ''): string =>
	state === '' ? m.enduser_filter_all() : LABEL[state]();

/** Moss is well, amber waits for the person, red is shut, grey has nothing to wait for. */
export const STATE_DOT: Record<AccountState, string> = {
	active: 'text-moss',
	unconfirmed: 'text-amber',
	anonymous: 'text-gray-9',
	banned: 'text-red'
};

/** What a row shows as the account's name: the person's name, the address, or "no address". */
export const accountName = (account: Pick<Account, 'name' | 'email'>): string =>
	account.name ?? account.email ?? m.enduser_no_address();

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
	return PROVIDER[kind] ?? kind;
}

/** Who set a way in; null: not known, or nobody had to. */
export const setByLabel = (setBy: WayIn['set_by']): string =>
	setBy === null
		? '—'
		: {
				user: m.acct_set_by_person,
				admin: m.acct_set_by_admin,
				import: m.acct_set_by_import,
				key: m.acct_set_by_key
			}[setBy]();

/** One event in plain words. */
export function eventText(event: AccountEvent): string {
	const way = wayLabel(event.way ?? '');
	switch (event.kind) {
		case 'password_ended':
			// Without a way nobody proved the address: it went with a second step that an admin
			// reset, or with "That was not me".
			return event.way
				? m.acct_event_password_ended({ via: way })
				: m.acct_event_password_removed();
		case 'password_set':
			return m.acct_event_password_set();
		case 'address_confirmed':
			return m.acct_event_address_confirmed();
		case 'address_changed':
			return m.acct_event_address_changed();
		case 'way_added':
			return m.acct_event_way_added({ way });
		case 'way_removed':
			return m.acct_event_way_removed({ way });
		case 'joined':
			return m.acct_event_joined();
		case 'banned':
			return m.acct_event_banned();
		case 'unbanned':
			return m.acct_event_unbanned();
		case 'not_me':
			return event.about && event.changed_at
				? m.acct_event_not_me({
						what: NOT_ME[event.about](),
						when: dayTime(event.changed_at)
					})
				: m.acct_event_not_me_elsewhere();
	}
}

/** What the mail was about whose button "That was not me" was pressed. */
const NOT_ME: Record<NonNullable<AccountEvent['about']>, () => string> = {
	password_changed: m.acct_not_me_password_changed,
	provider_added: m.acct_not_me_provider_added,
	passkey_added: m.acct_not_me_passkey_added,
	passkey_removed: m.acct_not_me_passkey_removed,
	authenticator_added: m.acct_not_me_authenticator_added,
	authenticator_removed: m.acct_not_me_authenticator_removed,
	recovery_codes_made: m.acct_not_me_recovery_codes_made,
	recovery_code_used: m.acct_not_me_recovery_code_used,
	recovery_codes_deleted: m.acct_not_me_recovery_codes_deleted,
	new_browser: m.acct_not_me_new_browser,
	password_elsewhere: m.acct_not_me_password_elsewhere,
	wrong_codes: m.acct_not_me_wrong_codes
};

/** An app is confirmed within this time of being started, and its `created_at` is the start. */
const SETTING_UP = 5 * 60_000;

/**
 * An authenticator app that came between the change its owner reported and their press of "That
 * was not me". The press takes everything else away and leaves an app alone (auth.md, Phase B),
 * so this one may be a stranger's, and only a reset of the second step takes it off.
 */
export const maybeAStrangers = (factor: SecondStep, events: AccountEvent[]): boolean => {
	const added = Date.parse(factor.created_at);
	return (
		factor.kind === 'totp' &&
		events.some((event) => {
			if (event.kind !== 'not_me' || !event.changed_at) return false;
			const start = event.about === 'authenticator_added' ? SETTING_UP : 0;
			return added >= Date.parse(event.changed_at) - start && added <= Date.parse(event.at);
		})
	);
};

// ------------------------------------------------------------------- calls

/**
 * `attribute` + `value`: only accounts whose attribute has exactly this value (AT-05). Half a
 * filter filters nothing.
 */
export type AccountFilters = {
	search: string;
	status: AccountState | '';
	attribute: string;
	value: string;
};

export type AccountRef = { projectId: string; userId: string };
const path = (ref: AccountRef) => ({ project_id: ref.projectId, user_id: ref.userId });

export const accountKeys = {
	list: (projectId: string, filters: AccountFilters) =>
		['project', projectId, 'auth', 'users', filters] as const,
	one: (ref: AccountRef) => ['project', ref.projectId, 'auth', 'user', ref.userId] as const
};

export const accountsQuery = (projectId: string, filters: AccountFilters) =>
	infiniteQueryOptions({
		queryKey: accountKeys.list(projectId, filters),
		queryFn: ({ pageParam }): Promise<AccountPage> =>
			unwrap(
				draftApi.GET('/v1/projects/{project_id}/users', {
					params: {
						path: { project_id: projectId },
						query: {
							limit: 50,
							...(pageParam ? { cursor: pageParam } : {}),
							...(filters.search ? { search: filters.search } : {}),
							...(filters.status ? { status: filters.status } : {}),
							...(filters.attribute && filters.value !== ''
								? { attribute: filters.attribute, value: filters.value }
								: {})
						}
					}
				})
			),
		initialPageParam: '',
		getNextPageParam: (last) => last.next_cursor ?? undefined
	});

export const accountQuery = (ref: AccountRef) =>
	queryOptions({
		queryKey: accountKeys.one(ref),
		queryFn: (): Promise<AccountDetail> =>
			unwrap(
				draftApi.GET('/v1/projects/{project_id}/users/{user_id}', {
					params: { path: path(ref) }
				})
			)
	});

/** Sets (or with `null` clears) attribute values of one account. */
export const setAccountAttributes = (
	ref: AccountRef,
	values: Record<string, AttributeValue>
): Promise<AccountDetail> =>
	unwrap(
		draftApi.PATCH('/v1/projects/{project_id}/users/{user_id}/attributes', {
			params: { path: path(ref) },
			body: values
		})
	);

/** `until`: when the ban ends, null until it is lifted. `held`: waits for an admin (202). */
export async function banAccount(
	ref: AccountRef,
	ban: { reason: string; until: string | null }
): Promise<{ held: boolean }> {
	const { status } = await unwrapWithStatus(
		draftApi.POST('/v1/projects/{project_id}/users/{user_id}/ban', {
			params: { path: path(ref) },
			body: ban
		})
	);
	return { held: status === 202 };
}

/** Lifts this project's ban; the workspace's ban of the person stays (409 when it is the only one). */
export async function unbanAccount(ref: AccountRef): Promise<{ held: boolean }> {
	const { status } = await unwrapWithStatus(
		draftApi.POST('/v1/projects/{project_id}/users/{user_id}/unban', {
			params: { path: path(ref) }
		})
	);
	return { held: status === 202 };
}

/** Deletes the account from its project; `confirm` is its address (or id, without one). */
export const deleteAccount = (ref: AccountRef, confirm: string): Promise<unknown> =>
	unwrap(
		draftApi.DELETE('/v1/projects/{project_id}/users/{user_id}', {
			params: { path: path(ref) },
			body: { confirm }
		})
	);

/** Ends one session, or every one of this project without `sessionId`. */
export const endSessions = (ref: AccountRef, sessionId?: string): Promise<unknown> =>
	unwrap(
		sessionId
			? draftApi.DELETE('/v1/projects/{project_id}/users/{user_id}/sessions/{session_id}', {
					params: { path: { ...path(ref), session_id: sessionId } }
				})
			: draftApi.POST('/v1/projects/{project_id}/users/{user_id}/sessions/revoke', {
					params: { path: path(ref) }
				})
	);

/** Mails the account's address a link to set a new password. */
export const sendPasswordLink = (ref: AccountRef): Promise<unknown> =>
	unwrap(
		draftApi.POST('/v1/projects/{project_id}/users/{user_id}/password-link', {
			params: { path: path(ref) }
		})
	);

/** Takes the second step, the codes and the passkeys away, and the password unless it is kept. */
export const resetSecondStep = (
	ref: AccountRef,
	keepPassword: boolean
): Promise<{ way_left: boolean }> =>
	unwrap(
		draftApi.POST('/v1/projects/{project_id}/users/{user_id}/second-step/reset', {
			params: { path: path(ref) },
			body: { keep_password: keepPassword }
		})
	);

/** What is stored about the account, as one JSON document (UU PDP). */
export const exportAccount = (ref: AccountRef): Promise<unknown> =>
	unwrap(
		draftApi.GET('/v1/projects/{project_id}/users/{user_id}/export', {
			params: { path: path(ref) }
		})
	);

export type NewAccount = Schemas['EndUserAccountCreate'];

/** Adds an account to the project (`invite`: mails an invitation instead). Admins, people only. */
export const createAccount = (projectId: string, body: NewAccount): Promise<Account> =>
	unwrap(
		draftApi.POST('/v1/projects/{project_id}/users', {
			params: { path: { project_id: projectId } },
			body
		})
	);

/** The project's account with exactly this address, if the list finds one. */
export async function accountByEmail(
	projectId: string,
	email: string
): Promise<Account | undefined> {
	const page = await unwrap(
		draftApi.GET('/v1/projects/{project_id}/users', {
			params: { path: { project_id: projectId }, query: { limit: 50, search: email } }
		})
	);
	const wanted = email.trim().toLowerCase();
	return page.data.find((account) => account.email?.toLowerCase() === wanted);
}
