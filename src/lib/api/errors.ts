import { m } from '#lib/paraglide/messages.js';
import type { Problem, ProblemCode } from './types';

/** Client-side failure codes that never come from the server. */
export type ClientErrorCode = 'network' | 'unknown';
export type ErrorCode = ProblemCode | ClientErrorCode;

/**
 * Every failure of an API call ends up as an ApiError: a problem document from the server
 * (RFC 9457 with a stable `code`), a network failure, or an unexpected response.
 * `message` is always our own copy, never the server's `detail` text.
 */
export class ApiError extends Error {
	readonly status: number;
	readonly code: ErrorCode;
	readonly fields: Record<string, string>;
	readonly requestId: string | undefined;

	constructor(init: {
		status: number;
		code: ErrorCode;
		fields?: Record<string, string>;
		requestId?: string;
	}) {
		super(errorMessage(init.code));
		this.name = 'ApiError';
		this.status = init.status;
		this.code = init.code;
		this.fields = init.fields ?? {};
		this.requestId = init.requestId;
	}
}

const CODE_COPY: Record<ErrorCode, () => string> = {
	bad_request: m.error_bad_request,
	validation_failed: m.error_validation_failed,
	unauthenticated: m.error_unauthenticated,
	invalid_credentials: m.error_invalid_credentials,
	mfa_invalid: m.error_mfa_invalid,
	session_expired: m.error_session_expired,
	csrf_rejected: m.error_csrf_rejected,
	forbidden: m.error_forbidden,
	not_found: m.error_not_found,
	conflict: m.error_conflict,
	already_set_up: m.error_already_set_up,
	setup_token_invalid: m.error_setup_token_invalid,
	name_taken: m.error_name_taken,
	email_taken: m.error_email_taken,
	sign_in_required: m.error_sign_in_required,
	last_owner: m.error_last_owner,
	confirmation_mismatch: m.error_confirmation_mismatch,
	production_protected: m.error_production_protected,
	approval_not_pending: m.error_approval_not_pending,
	mfa_setup_required: m.error_mfa_setup_required,
	last_operator: m.error_last_operator,
	node_not_drained: m.error_node_not_drained,
	rate_limited: m.error_rate_limited,
	payload_too_large: m.error_payload_too_large,
	internal: m.error_internal,
	network: m.error_network,
	unknown: m.error_unknown
};

export const ERROR_CODES = Object.keys(CODE_COPY) as ErrorCode[];

export function isKnownCode(code: unknown): code is ErrorCode {
	return typeof code === 'string' && Object.hasOwn(CODE_COPY, code);
}

/** One short sentence: what happened and what to do. */
export function errorMessage(code: ErrorCode): string {
	return CODE_COPY[code]();
}

const FIELD_COPY: Record<string, (field: string) => string> = {
	required: () => m.field_required(),
	too_short: (field) =>
		field.includes('password') ? m.field_password_too_short() : m.field_too_short(),
	too_long: () => m.field_too_long(),
	invalid_format: (field) =>
		field.includes('email') ? m.field_email_invalid() : m.field_invalid_format(),
	taken: () => m.field_taken()
};

/** Copy for a field-level error code from `Problem.errors[]`. Unknown codes get a generic message. */
export function fieldMessage(field: string, code: string): string {
	return (FIELD_COPY[code] ?? (() => m.field_invalid_format()))(field);
}

function isProblem(value: unknown): value is Problem {
	return typeof value === 'object' && value !== null && 'code' in value && 'status' in value;
}

/** Builds an ApiError from whatever openapi-fetch returned (or threw). */
export function toApiError(error: unknown, response?: Response): ApiError {
	if (error instanceof ApiError) return error;
	if (isProblem(error)) {
		const fields: Record<string, string> = {};
		for (const item of error.errors ?? []) {
			fields[item.field] ??= fieldMessage(item.field, item.code);
		}
		return new ApiError({
			status: error.status,
			code: isKnownCode(error.code) ? error.code : statusFallback(error.status),
			fields,
			requestId: error.request_id ?? response?.headers.get('x-request-id') ?? undefined
		});
	}
	if (response) {
		return new ApiError({
			status: response.status,
			code: statusFallback(response.status),
			requestId: response.headers.get('x-request-id') ?? undefined
		});
	}
	// fetch() rejected: offline, DNS, CORS or the server is down.
	return new ApiError({ status: 0, code: error instanceof TypeError ? 'network' : 'unknown' });
}

/** When the body is not a problem document we still say something useful based on the status. */
export function statusFallback(status: number): ErrorCode {
	if (status === 401) return 'unauthenticated';
	if (status === 403) return 'forbidden';
	if (status === 404) return 'not_found';
	if (status === 409) return 'conflict';
	if (status === 413) return 'payload_too_large';
	if (status === 422) return 'validation_failed';
	if (status === 429) return 'rate_limited';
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
