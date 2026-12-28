import { m } from '#lib/paraglide/messages.js';
import { getLocale } from '#lib/paraglide/runtime.js';
import type { components as DraftComponents } from './schema-draft';
import type { Problem, ProblemCode } from './types';

/** Client-side failure codes that never come from the server. */
/** `cancelled`: the person declined to confirm their sign-in, so nothing was sent; say nothing. */
export type ClientErrorCode = 'network' | 'unknown' | 'cancelled';
export type ErrorCode = ProblemCode | ClientErrorCode;

/**
 * Every failure of an API call ends up as an ApiError: a problem document from the server
 * (RFC 9457 with a stable `code`), a network failure, or an unexpected response.
 * `message` is always our own copy, never the server's `detail` text; only a `does_not_fit`
 * field from a server that sends no numbers for it shows the detail ([`doesNotFitMessage`]).
 */
export class ApiError extends Error {
	readonly status: number;
	readonly code: ErrorCode;
	/** The problem's own code, also one this dashboard does not know yet (contract drafts). */
	readonly problem: string;
	readonly fields: Record<string, string>;
	/** `tier_limit_exceeded`: per field, the most the tier allows (`null`: not at all). */
	readonly limits: Record<string, number | null>;
	readonly requestId: string | undefined;
	/** `query_failed` only: what Postgres said (see `postgresError`). */
	readonly postgres: PostgresError | undefined;
	/** `Retry-After` of the answer, in seconds: how long a `rate_limited` caller should wait. */
	readonly retryAfterS: number | undefined;
	/** `compose_invalid` and `compose_not_supported`: what in the file, and on which line. */
	readonly findings: readonly ComposeFinding[];

	constructor(init: {
		status: number;
		code: ErrorCode;
		problem?: string;
		fields?: Record<string, string>;
		limits?: Record<string, number | null>;
		requestId?: string;
		postgres?: PostgresError;
		retryAfterS?: number;
		findings?: readonly ComposeFinding[];
	}) {
		super();
		this.name = 'ApiError';
		// Read when shown, not when built: the sentences may load a moment after the error was
		// made, and the language may change while it is on screen.
		Object.defineProperty(this, 'message', {
			get: () =>
				this.code === 'cancelled'
					? ''
					: ((this.code === 'rate_limited' && this.retryAfterS !== undefined
							? WAIT_COPY.rateLimited?.(this.retryAfterS)
							: undefined) ?? errorMessage(this.code))
		});
		this.status = init.status;
		this.code = init.code;
		this.problem = init.problem ?? init.code;
		this.retryAfterS = init.retryAfterS;
		this.fields = init.fields ?? {};
		this.limits = init.limits ?? {};
		this.requestId = init.requestId;
		this.postgres = init.postgres;
		this.findings = init.findings ?? [];
	}
}

/** One thing in somebody's docker-compose.yml (features/apps has the sentences). */
export type ComposeFinding = DraftComponents['schemas']['AppFinding'];

/**
 * A Postgres error from the SQL console (`422 query_failed`). The message is the database's own
 * text about the user's own statement, shown as plain text next to our copy; it is the one place
 * where server text is displayed, because without it a console is useless.
 */
export type PostgresError = {
	sqlstate: string | undefined;
	/** 1-based character position in the statement. */
	position: number | undefined;
	message: string | undefined;
};

/**
 * The codes any screen can meet. Their sentences are in `./error-copy`, which loads when the
 * first request fails (`loadErrorCopy`): every page needs the names to tell errors apart, only
 * a failure needs the words. A code only one area answers with (the SQL console, the Servers
 * area, first-time setup) is added by that area's API module with `addErrorCopy`, so its
 * sentences load with the area.
 */
export const CORE_CODES = [
	'bad_request',
	'validation_failed',
	'unauthenticated',
	'invalid_credentials',
	'mfa_invalid',
	'session_expired',
	'csrf_rejected',
	'forbidden',
	'not_found',
	'overloaded',
	'plan_required',
	'conflict',
	'name_taken',
	'email_taken',
	'sign_in_required',
	'last_owner',
	'confirmation_mismatch',
	'production_protected',
	'approval_not_pending',
	'mfa_setup_required',
	// Asked again after a confirmation (README "Recent sign-in"): the confirmation did not hold.
	'recent_sign_in_required',
	'variable_managed',
	'database_busy',
	// A new database password is still taking over from the last one.
	'rotation_in_progress',
	'database_not_ready',
	'approval_invalid',
	'rate_limited',
	'payload_too_large',
	// What was sent did not arrive in time (408).
	'request_timeout',
	// A registry push while a self-hosted server's disk is almost full (507, draft contract).
	'disk_full',
	'internal',
	// Admin console (admin.md): a disabled account signing in, a suspended project deploying,
	// an operator someone tried to disable.
	'account_disabled',
	'account_is_operator',
	'project_suspended',
	// Platform billing (compute.md "Plan limits"): a custom domain over the plan's count, a
	// third Free project started while two run, Free compute while the servers are full, a
	// build while the workspace's credit is used up.
	'plan_limit',
	'free_active_limit',
	'capacity',
	'credit_exhausted',
	// Instance mail over its hourly quota (auth.md); a workspace being deleted (leaving.md).
	'mail_quota_exceeded',
	'workspace_pending_deletion',
	// The workspace's plan is unpaid: it holds nothing new until it is paid.
	'payment_required',
	// The Data API needs a newer server: it is updated first.
	'data_api_not_ready',
	// A server settings group that backend.env sets is read-only in the console (self-host.md).
	'set_in_environment',
	// A preview's key or token writes no attribute and no balance (auth.md).
	'not_in_preview'
] as const satisfies readonly ErrorCode[];

// Always here: what to say when nothing could be loaded at all.
const CODE_COPY: Partial<Record<ErrorCode, () => string>> = {
	network: m.error_network,
	unknown: m.error_unknown
};
const KNOWN = new Set<string>([...CORE_CODES, 'network', 'unknown']);
const FIELD_COPY: Record<string, (field: string) => string> = {};
/** Sentences that name a wait; they load with the rest of the copy (`error-copy.ts`). */
const WAIT_COPY: { rateLimited?: (seconds: number) => string } = {};

export function addWaitCopy(copy: typeof WAIT_COPY): void {
	Object.assign(WAIT_COPY, copy);
}

/** `Retry-After` as seconds from now: the header holds seconds or an HTTP date. */
export function retryAfterSeconds(
	value: string | null | undefined,
	now = Date.now()
): number | undefined {
	const text = value?.trim();
	if (!text) return undefined;
	if (/^\d+$/.test(text)) return Number(text);
	const at = Date.parse(text);
	return Number.isNaN(at) ? undefined : Math.max(0, Math.ceil((at - now) / 1000));
}

export function addErrorCopy(
	copy: Partial<Record<ErrorCode, () => string>>,
	fields: Record<string, (field: string) => string> = {}
): void {
	Object.assign(CODE_COPY, copy);
	Object.assign(FIELD_COPY, fields);
	for (const code of Object.keys(copy)) KNOWN.add(code);
}

let copy: Promise<unknown> | undefined;
/**
 * Loads the sentences for the core codes; await it before building an error from a response.
 * Offline it cannot load: the error then reads as the network failure it is.
 */
export function loadErrorCopy(): Promise<unknown> {
	return (copy ??= import('./error-copy.js').catch(() => (copy = undefined)));
}

/** Every code known right now (what is loaded decides for the areas' own codes). */
export const errorCodes = () => [...KNOWN] as ErrorCode[];

export function isKnownCode(code: unknown): code is ErrorCode {
	return typeof code === 'string' && KNOWN.has(code);
}

/** One short sentence: what happened and what to do. */
export function errorMessage(code: ErrorCode): string {
	return (CODE_COPY[code] ?? m.error_unknown)();
}

/** Copy for a field-level error code from `Problem.errors[]`. Unknown codes get a generic message. */
const GIB = 1024 ** 3;

/**
 * `does_not_fit` with its `limit`, the largest value of the field that fits on the server now:
 * the console's own sentence, in the reader's language, answering "how much can I have then?".
 * Sizes in GiB from 1 GiB on with one decimal ("Paling banyak 3,5 GiB per instance"), CPU in
 * cores. `null` without a number (an older server): then its `detail` is shown.
 */
export function doesNotFitMessage(item: unknown): string | null {
	const { field, limit } = (item ?? {}) as { field?: unknown; limit?: unknown };
	if (typeof limit !== 'number' || limit < 0) return null;
	const locale = getLocale() === 'en' ? 'en-GB' : 'id-ID';
	const num = (value: number, digits: number) =>
		new Intl.NumberFormat(locale, { maximumFractionDigits: digits }).format(value);
	const size = (bytes: number) =>
		bytes >= GIB ? `${num(bytes / GIB, 1)} GiB` : `${num(bytes / 1024 ** 2, 0)} MiB`;
	switch (field) {
		case 'replicas':
			return m.field_does_not_fit_instances({ limit: num(limit, 0) });
		case 'resources.memory_bytes':
			return m.field_does_not_fit_per_instance({ limit: size(limit) });
		case 'resources.cpu_millis':
			return m.field_does_not_fit_cores({ limit: num(limit / 1000, 2) });
		case 'memory_bytes':
			return m.field_does_not_fit_database({ limit: size(limit) });
		case 'backup_id':
			return m.field_does_not_fit_restore({ limit: size(limit) });
		// Of a sandbox: its sizes are in MiB.
		case 'memory_mb':
			return m.field_does_not_fit_sandbox({ limit: size(limit * 1024 ** 2) });
		default:
			return null;
	}
}

export function fieldMessage(field: string, code: string): string {
	return (FIELD_COPY[code] ?? FIELD_COPY.invalid_format ?? m.error_unknown)(field);
}

function isProblem(value: unknown): value is Problem {
	return typeof value === 'object' && value !== null && 'code' in value && 'status' in value;
}

/** Builds an ApiError from whatever openapi-fetch returned (or threw). */
/**
 * A part this server does not offer: `501 not_supported` (the part's feature is absent from
 * `Meta.features`), or 404 from an older server that has no such route. The page says so instead
 * of "not found" (the project or environment itself is there, or the shell would not have
 * rendered).
 */
export function notOnServer(error: unknown): boolean {
	return error instanceof ApiError && (error.status === 501 || error.status === 404);
}

export function toApiError(error: unknown, response?: Response): ApiError {
	if (error instanceof ApiError) return error;
	if (isProblem(error)) {
		const fields: Record<string, string> = {};
		const limits: Record<string, number | null> = {};
		for (const item of error.errors ?? []) {
			fields[item.field] ??=
				(item.code === 'does_not_fit' && doesNotFitMessage(item)) ||
				(item.code === 'does_not_fit' && typeof error.detail === 'string' && error.detail !== ''
					? error.detail.slice(0, 300)
					: fieldMessage(item.field, item.code));
			// `excluded_paths[2]`, `events[0]`: the form shows the list as one field.
			const list = item.field.replace(/\[\d+\]$/, '');
			if (list !== item.field) fields[list] ??= fields[item.field];
			if (item.code === 'tier_limit') {
				const limit = (item as { limit?: unknown }).limit;
				limits[item.field] = typeof limit === 'number' ? limit : null;
			}
		}
		const code = isKnownCode(error.code) ? error.code : statusFallback(error.status);
		return new ApiError({
			status: error.status,
			code,
			problem: error.code,
			fields,
			limits,
			requestId: error.request_id ?? response?.headers.get('x-request-id') ?? undefined,
			retryAfterS: retryAfterSeconds(response?.headers.get('retry-after')),
			...(code === 'query_failed' ? { postgres: postgresError(error) } : {}),
			...(Array.isArray((error as { findings?: unknown }).findings)
				? { findings: (error as { findings?: unknown }).findings as ComposeFinding[] }
				: {})
		});
	}
	if (response) {
		return new ApiError({
			status: response.status,
			code: statusFallback(response.status),
			requestId: response.headers.get('x-request-id') ?? undefined,
			retryAfterS: retryAfterSeconds(response.headers.get('retry-after'))
		});
	}
	// fetch() rejected: offline, DNS, CORS or the server is down.
	return new ApiError({ status: 0, code: error instanceof TypeError ? 'network' : 'unknown' });
}

function postgresError(problem: Problem): PostgresError {
	const position = problem.position;
	return {
		sqlstate:
			typeof problem.sqlstate === 'string' && /^[0-9A-Z]{5}$/.test(problem.sqlstate)
				? problem.sqlstate
				: undefined,
		position: Number.isInteger(position) && position! > 0 ? position : undefined,
		message: typeof problem.detail === 'string' ? problem.detail.slice(0, 2000) : undefined
	};
}

/** When the body is not a problem document we still say something useful based on the status. */
export function statusFallback(status: number): ErrorCode {
	if (status === 401) return 'unauthenticated';
	if (status === 403) return 'forbidden';
	if (status === 404) return 'not_found';
	if (status === 408) return 'request_timeout';
	if (status === 409) return 'conflict';
	if (status === 413) return 'payload_too_large';
	if (status === 422) return 'validation_failed';
	if (status === 429) return 'rate_limited';
	// 503 always means "not now" (load shedding, a part still starting): retrying is the advice.
	if (status === 503) return 'overloaded';
	if (status >= 500) return 'internal';
	if (status >= 400) return 'bad_request';
	return 'unknown';
}

/** Message for any thrown value (used by toasts and inline error rows). */
export function describeError(error: unknown): string {
	return error instanceof ApiError ? error.message : errorMessage('unknown');
}

export function hasCode(error: unknown, ...codes: ErrorCode[]): boolean {
	return error instanceof ApiError && codes.includes(error.code);
}
