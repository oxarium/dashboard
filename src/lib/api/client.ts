import { PUBLIC_API_URL } from '$app/env/public';
import type { Client } from 'openapi-fetch';
import { ApiError, loadErrorCopy, toApiError } from './errors';
import type { paths } from './schema';
import type { components, paths as draftPaths } from './schema-draft';

type Listener = () => void;
let sessionLostListener: Listener | undefined;
let mfaSetupListener: Listener | undefined;

/** Registered once by the app shell: called when the server says the session is gone. */
export function onSessionLost(listener: Listener): void {
	sessionLostListener = listener;
}

/**
 * Registered by the signed-in shell: called when a change was refused because the account
 * must turn on two-step verification first (`403 mfa_setup_required`). The caller still gets
 * the error, so forms keep their input and show their own message.
 */
export function onMfaSetupRequired(listener: Listener | undefined): void {
	mfaSetupListener = listener;
}

/**
 * Registered by the signed-in shell: asked when an action needs a recent sign-in (`403
 * recent_sign_in_required`, README "Recent sign-in"). It confirms the sign-in and answers true,
 * or answers false when the person declines. One question at a time: requests refused together
 * wait for the same answer.
 */
type Confirm = () => Promise<boolean>;
let confirmListener: Confirm | undefined;
let asking: Promise<boolean> | undefined;

export function onRecentSignInRequired(listener: Confirm | undefined): void {
	confirmListener = listener;
}

function confirmSignIn(listener: Confirm): Promise<boolean> {
	asking ??= listener().finally(() => (asking = undefined));
	return asking;
}

const SESSION_GONE = new Set(['unauthenticated', 'session_expired']);

async function problemCode(response: Response): Promise<string | undefined> {
	try {
		const body: unknown = await response.clone().json();
		const code = (body as { code?: unknown } | null)?.code;
		return typeof code === 'string' ? code : undefined;
	} catch {
		// Not a problem document; leave it to the caller.
		return undefined;
	}
}

/** Tell the shell when the server says the session is gone, or two-step setup is required. */
async function notify(response: Response): Promise<void> {
	if (response.status === 401 && sessionLostListener) {
		const code = await problemCode(response);
		if (code && SESSION_GONE.has(code)) sessionLostListener();
	} else if (response.status === 403 && mfaSetupListener) {
		if ((await problemCode(response)) === 'mfa_setup_required') mfaSetupListener();
	}
}

type Scalar = string | number | boolean | null | undefined;
type Init = {
	params?: {
		path?: Record<string, Scalar>;
		query?: Record<string, Scalar | Scalar[]>;
		header?: Record<string, string>;
	};
	body?: unknown;
	/** `no-store` for an answer the server lets the browser keep but this screen must see fresh. */
	cache?: RequestCache;
	/** The request goes on when the page is left right after it (a decision someone just made). */
	keepalive?: boolean;
};

/**
 * One call to the API: path parameters filled in, query appended, body as JSON, the session
 * cookie sent. Answers what openapi-fetch answers (`{ data, error, response }`) in 0.4 KB instead
 * of its 2.9 KB: the app uses none of its serialisers, parsers or middleware chain.
 */
async function request(method: string, path: string, init: Init = {}): Promise<Result<unknown>> {
	let url =
		PUBLIC_API_URL +
		path.replace(/\{([^}]+)\}/g, (_, name: string) =>
			encodeURIComponent(String(init.params?.path?.[name]))
		);
	const query = new URLSearchParams();
	for (const [key, value] of Object.entries(init.params?.query ?? {})) {
		for (const item of Array.isArray(value) ? value : [value]) {
			if (item !== undefined && item !== null) query.append(key, String(item));
		}
	}
	const search = query.toString();
	if (search) url += `?${search}`;

	const json = init.body !== undefined;
	// `globalThis.fetch` is read at call time so the development mock can replace it.
	const send = () =>
		globalThis.fetch(url, {
			method,
			credentials: 'include',
			headers: {
				Accept: 'application/json',
				...(json ? { 'Content-Type': 'application/json' } : {}),
				...init.params?.header
			},
			...(json ? { body: JSON.stringify(init.body) } : {}),
			...(init.cache ? { cache: init.cache } : {}),
			...(init.keepalive ? { keepalive: true } : {})
		});
	let response = await send();
	await notify(response);
	// An action that outlives a stolen session: confirm the sign-in, then send the same request
	// once more. Declined: nothing was done, and the caller hears it as `cancelled`.
	const listener = confirmListener;
	if (
		response.status === 403 &&
		listener &&
		(await problemCode(response)) === 'recent_sign_in_required'
	) {
		if (!(await confirmSignIn(listener))) throw new ApiError({ status: 0, code: 'cancelled' });
		response = await send();
		await notify(response);
	}

	const text = response.status === 204 ? '' : await response.text();
	if (response.ok) return { data: text ? (JSON.parse(text) as unknown) : undefined, response };
	let error: unknown = text || undefined;
	try {
		error = JSON.parse(text);
	} catch {
		// Not JSON (a proxy's error page): `toApiError` falls back to the status.
	}
	return { error, response };
}

type Methods<Paths extends object> = Pick<
	Client<Paths>,
	'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'
>;
const call = (method: string) => (path: string, init?: Init) => request(method, path, init);

/** Typed by the contract (`schema.d.ts`); the types are openapi-fetch's, the code is `request`. */
export const api = {
	GET: call('GET'),
	POST: call('POST'),
	PUT: call('PUT'),
	PATCH: call('PATCH'),
	DELETE: call('DELETE')
} as unknown as Methods<paths>;

/**
 * The same client, typed by a contract draft that is not merged yet (`npm run gen:api:draft`,
 * today iteration 4: compute). Only called when `/v1/meta` lists the feature the draft adds.
 * When the draft lands in `contract/openapi.yaml`, its callers move to `api` and this goes.
 */
export const draftApi = api as unknown as Methods<draftPaths>;

type Result<T> = { data?: T; error?: unknown; response: Response };

/**
 * Calls the dashboard proposes for the contract before any draft has them: untyped, so each
 * caller states the answer it expects. Only the development mock answers them until a draft
 * lands; then the caller moves to `draftApi`.
 */
export const proposalApi = api as unknown as Record<
	'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE',
	(path: string, init?: Init) => Promise<Result<unknown>>
>;

/** The ApiError of a failed call, with its sentences loaded. */
async function failure(error: unknown, response?: Response): Promise<ApiError> {
	await loadErrorCopy();
	return toApiError(error, response);
}

/** Awaits an API call and returns its data, or throws an ApiError. */
export async function unwrap<T>(call: Promise<Result<T>>): Promise<T> {
	let result: Result<T>;
	try {
		result = await call;
	} catch (error) {
		throw await failure(error);
	}
	if (result.error !== undefined || !result.response.ok) {
		throw await failure(result.error, result.response);
	}
	return result.data as T;
}

/** Like unwrap, but also returns the HTTP status (needed where 200 and 202 mean different things). */
export async function unwrapWithStatus<T>(
	call: Promise<Result<T>>
): Promise<{ status: number; data: T }> {
	let result: Result<T>;
	try {
		result = await call;
	} catch (error) {
		throw await failure(error);
	}
	if (result.error !== undefined || !result.response.ok) {
		throw await failure(result.error, result.response);
	}
	return { status: result.response.status, data: result.data as T };
}

/**
 * Like unwrap, for a write that waits for an approval only when a token asks for it (`202`): the
 * console asks for a person, who gets the changed thing itself.
 */
export async function unwrapApplied<T>(
	call: Promise<Result<T>>
): Promise<Exclude<T, components['schemas']['Approval']>> {
	const { status, data } = await unwrapWithStatus(call);
	if (status === 202) throw new ApiError({ status, code: 'unknown' });
	return data as Exclude<T, components['schemas']['Approval']>;
}

export { ApiError };
