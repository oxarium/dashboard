import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
// The areas that add their own codes (see `addErrorCopy`): with them loaded, the contract is covered.
import './error-copy';
import '#lib/features/addons/api.js';
import '#lib/features/apps/api.js';
import '#lib/features/apps/backups.js';
import '#lib/features/auth/setup-errors.js';
import '#lib/features/compute/errors.js';
import '#lib/features/databases/api.js';
import '#lib/features/fleet/api.js';
import '#lib/features/billing/errors.js';
import '#lib/features/enduser/errors.js';
import '#lib/features/imports/errors.js';
import '#lib/features/sandboxes/errors.js';
import '#lib/features/analytics/v2/api.js';
import { locales } from '#lib/paraglide/runtime.js';
import { withLocale } from '#lib/i18n/test-locale.js';
import {
	ApiError,
	errorCodes,
	describeError,
	doesNotFitMessage,
	errorMessage,
	fieldMessage,
	hasCode,
	isKnownCode,
	loadErrorCopy,
	notOnServer,
	retryAfterSeconds,
	statusFallback,
	toApiError
} from './errors';

vi.mock('$app/env/public', () => ({ PUBLIC_API_URL: 'https://api.example.com' }));

/** Problem codes enumerated by the contract (read from the generated schema). */
function contractCodes(file = './schema.d.ts'): string[] {
	const schema = readFileSync(new URL(file, import.meta.url), 'utf8');
	const line = schema.match(/code: ("bad_request"[^;]+);/)?.[1] ?? '';
	return [...line.matchAll(/"([a-z_]+)"/g)].map((match) => match[1]);
}

describe('error copy', () => {
	it('covers every problem code in the contract', () => {
		const codes = contractCodes();
		expect(codes.length).toBeGreaterThan(10);
		for (const code of codes) expect(isKnownCode(code), code).toBe(true);
	});

	it('covers every problem code in the contract drafts the screens use', () => {
		for (const code of contractCodes('./schema-draft.d.ts'))
			expect(isKnownCode(code), code).toBe(true);
	});

	it.each(locales)('has one short sentence per code in %s', (locale) => {
		withLocale(locale, () => {
			const seen = new Set<string>();
			for (const code of errorCodes()) {
				const text = errorMessage(code);
				expect(text.trim(), code).not.toBe('');
				expect(text.length, code).toBeLessThan(140);
				expect(text, code).not.toMatch(/[{}]/);
				seen.add(text);
			}
			// Distinct codes deserve distinct copy.
			expect(seen.size).toBe(errorCodes().length);
		});
	});

	it.each(['mfa_setup_required', 'last_operator', 'node_not_drained'] as const)(
		'has copy for the iteration-2 code %s in every language',
		(code) => {
			const texts = locales.map((locale) =>
				withLocale(locale, () => {
					const text = errorMessage(code);
					expect(text.trim()).not.toBe('');
					expect(text).not.toBe(errorMessage('unknown'));
					return text;
				})
			);
			expect(new Set(texts).size).toBe(locales.length);
		}
	);

	it('differs between languages', () => {
		const id = withLocale('id', () => errorMessage('invalid_credentials'));
		const en = withLocale('en', () => errorMessage('invalid_credentials'));
		expect(id).not.toBe(en);
	});
});

describe('toApiError', () => {
	it('maps a problem document and never uses the server detail', () => {
		const error = toApiError({
			type: 'about:blank',
			title: 'Conflict',
			status: 409,
			code: 'name_taken',
			detail: '<script>alert(1)</script> internal detail',
			request_id: 'req_1'
		});
		expect(error).toBeInstanceOf(ApiError);
		expect(error.status).toBe(409);
		expect(error.code).toBe('name_taken');
		expect(error.requestId).toBe('req_1');
		expect(error.message).toBe(errorMessage('name_taken'));
		expect(error.message).not.toContain('internal detail');
	});

	it('maps field errors to our own copy, first error per field wins', () => {
		const error = toApiError({
			status: 422,
			code: 'validation_failed',
			title: 'Invalid',
			errors: [
				{ field: 'email', code: 'invalid_format', message: 'server text' },
				{ field: 'email', code: 'required', message: 'second' },
				{ field: 'password', code: 'too_short', message: 'x' },
				{ field: 'name', code: 'something_new', message: 'x' }
			]
		});
		expect(Object.keys(error.fields).sort()).toEqual(['email', 'name', 'password']);
		expect(error.fields.email).toBe(fieldMessage('email', 'invalid_format'));
		expect(error.fields.password).toBe(fieldMessage('password', 'too_short'));
		expect(error.fields.name).toBe(fieldMessage('name', 'invalid_format'));
		expect(Object.values(error.fields).join(' ')).not.toContain('server text');
	});

	it('writes its own does_not_fit sentence from the largest value that fits', () => {
		const GIB = 1024 ** 3;
		const error = toApiError({
			status: 422,
			code: 'validation_failed',
			title: 'Invalid',
			detail: 'This server has no room for that: at most 3584 MiB per instance now.',
			errors: [
				{
					field: 'resources.memory_bytes',
					code: 'does_not_fit',
					resource: 'memory',
					limit: 3.5 * GIB
				} as never
			]
		});
		expect(error.fields['resources.memory_bytes']).toBe(
			'Terlalu besar untuk server ini. Paling banyak 3,5 GiB per instance saat ini.'
		);
		expect(doesNotFitMessage({ field: 'replicas', resource: 'memory', limit: 4 })).toBe(
			'Terlalu besar untuk server ini. Paling banyak 4 instance dengan ukuran ini.'
		);
		expect(
			doesNotFitMessage({ field: 'memory_bytes', resource: 'memory', limit: 768 * 1024 ** 2 })
		).toBe('Terlalu besar untuk server ini. Paling banyak 768 MiB saat ini.');
		expect(doesNotFitMessage({ field: 'resources.cpu_millis', resource: 'cpu', limit: 1500 })).toBe(
			'Terlalu besar untuk server ini. Paling banyak 1,5 inti per instance saat ini.'
		);
		expect(
			withLocale('en', () =>
				doesNotFitMessage({ field: 'resources.memory_bytes', resource: 'memory', limit: 3.5 * GIB })
			)
		).toBe('Too large for this server. At most 3.5 GiB per instance right now.');
		// No number (an older server) or a field it does not know: the server's detail.
		expect(doesNotFitMessage({ field: 'replicas' })).toBeNull();
		expect(doesNotFitMessage({ field: 'disk', limit: 1 })).toBeNull();
	});

	it('shows the detail of does_not_fit on its field: the server knows the room it has', () => {
		const detail = 'This server has no room for 768 MiB more for this service.';
		const error = toApiError({
			status: 422,
			code: 'validation_failed',
			title: 'Invalid',
			detail,
			errors: [
				{ field: 'replicas', code: 'does_not_fit' },
				{ field: 'name', code: 'required' }
			]
		});
		expect(error.fields.replicas).toBe(detail);
		expect(error.fields.name).toBe(fieldMessage('name', 'required'));
		expect(error.message).not.toContain('768');
	});

	it('keeps what the tier allows per field (tier_limit_exceeded)', () => {
		const error = toApiError({
			status: 422,
			code: 'tier_limit_exceeded',
			title: 'Beyond the tier',
			errors: [
				{ field: 'replicas', code: 'tier_limit', message: 'x', limit: 1 },
				{ field: 'sleep_after_s', code: 'tier_limit', message: 'x', limit: null },
				{ field: 'name', code: 'required', message: 'x' }
			]
		});
		expect(error.code).toBe('tier_limit_exceeded');
		expect(error.limits).toEqual({ replicas: 1, sleep_after_s: null });
		expect(error.fields.replicas).toBe(fieldMessage('replicas', 'tier_limit'));
		expect(toApiError({ status: 404, code: 'not_found', title: 'x' }).limits).toEqual({});
	});

	it('falls back on the status for unknown codes', () => {
		expect(toApiError({ status: 403, code: 'brand_new_code', title: 'x' }).code).toBe('forbidden');
	});

	it('uses the response when the body is not a problem', () => {
		const response = new Response('oops', { status: 502, headers: { 'x-request-id': 'req_2' } });
		const error = toApiError('oops', response);
		expect(error.code).toBe('internal');
		expect(error.requestId).toBe('req_2');
	});

	it('treats a rejected fetch as a network error', () => {
		expect(toApiError(new TypeError('Failed to fetch')).code).toBe('network');
		expect(toApiError(new Error('boom')).code).toBe('unknown');
	});

	it('returns an ApiError unchanged', () => {
		const error = new ApiError({ status: 404, code: 'not_found' });
		expect(toApiError(error)).toBe(error);
	});
});

describe('statusFallback', () => {
	it.each([
		[400, 'bad_request'],
		[401, 'unauthenticated'],
		[403, 'forbidden'],
		[404, 'not_found'],
		[408, 'request_timeout'],
		[409, 'conflict'],
		[413, 'payload_too_large'],
		[418, 'bad_request'],
		[422, 'validation_failed'],
		[429, 'rate_limited'],
		[500, 'internal'],
		[503, 'overloaded'],
		[200, 'unknown']
	] as const)('%i -> %s', (status, code) => {
		expect(statusFallback(status)).toBe(code);
	});
});

describe('helpers', () => {
	it('describeError never leaks foreign error text', () => {
		expect(describeError(new Error('secret token oxt_abc'))).toBe(errorMessage('unknown'));
		expect(describeError(new ApiError({ status: 429, code: 'rate_limited' }))).toBe(
			errorMessage('rate_limited')
		);
	});

	it('reads Retry-After as seconds or as a date', () => {
		expect(retryAfterSeconds('180')).toBe(180);
		expect(retryAfterSeconds(' 0 ')).toBe(0);
		const now = Date.parse('2026-12-14T10:00:00Z');
		expect(retryAfterSeconds('Mon, 14 Dec 2026 10:02:30 GMT', now)).toBe(150);
		expect(retryAfterSeconds('Mon, 14 Dec 2026 09:00:00 GMT', now)).toBe(0);
		expect(retryAfterSeconds(null)).toBeUndefined();
		expect(retryAfterSeconds('soon')).toBeUndefined();
	});

	it('says how long to wait when a rate limit names it', async () => {
		await loadErrorCopy();
		const answer = (headers: Record<string, string>) =>
			toApiError(
				{ status: 429, code: 'rate_limited' },
				new Response(null, { status: 429, headers })
			);
		expect(answer({ 'retry-after': '170' }).retryAfterS).toBe(170);
		withLocale('en', () => {
			expect(answer({ 'retry-after': '170' }).message).toBe(
				'Too many attempts. Try again in 3 min.'
			);
			expect(answer({ 'retry-after': '45' }).message).toBe('Too many attempts. Try again in 45 s.');
			expect(answer({}).message).toBe(errorMessage('rate_limited'));
		});
		withLocale('id', () => {
			expect(answer({ 'retry-after': '170' }).message).toBe(
				'Terlalu banyak percobaan. Coba lagi dalam 3 menit.'
			);
		});
	});

	it('hasCode matches only ApiErrors with one of the codes', () => {
		const error = new ApiError({ status: 409, code: 'last_owner' });
		expect(hasCode(error, 'conflict', 'last_owner')).toBe(true);
		expect(hasCode(error, 'conflict')).toBe(false);
		expect(hasCode(new Error('last_owner'), 'last_owner')).toBe(false);
	});

	it('notOnServer: 501 from a part the server lacks, 404 from an older server', () => {
		expect(notOnServer(toApiError({ status: 501, code: 'not_supported', title: 'x' }))).toBe(true);
		expect(notOnServer(new ApiError({ status: 404, code: 'not_found' }))).toBe(true);
		expect(notOnServer(new ApiError({ status: 409, code: 'conflict' }))).toBe(false);
		expect(notOnServer(new Error('501'))).toBe(false);
	});
});

describe('query_failed', () => {
	it('keeps what Postgres said, and only for query_failed', () => {
		const error = toApiError({
			status: 422,
			code: 'query_failed',
			title: 'Query failed',
			detail: 'syntax error at or near "FORM"',
			sqlstate: '42601',
			position: 10
		});
		expect(error.message).toBe(errorMessage('query_failed'));
		expect(error.postgres).toEqual({
			sqlstate: '42601',
			position: 10,
			message: 'syntax error at or near "FORM"'
		});
		const other = toApiError({ status: 409, code: 'conflict', title: 'x', detail: 'internal' });
		expect(other.postgres).toBeUndefined();
	});

	it('drops malformed SQLSTATEs and positions', () => {
		const error = toApiError({
			status: 422,
			code: 'query_failed',
			title: 'x',
			sqlstate: '<b>',
			position: -3
		});
		expect(error.postgres).toEqual({
			sqlstate: undefined,
			position: undefined,
			message: undefined
		});
	});
});

describe('sentences that load on the first failure', () => {
	it('knows the core codes by name before their sentences are loaded', async () => {
		vi.resetModules();
		const fresh = await import('./errors');
		// The code is kept (screens branch on it); only the words are the generic ones so far.
		const early = fresh.toApiError({ status: 409, code: 'name_taken', title: 'x' });
		expect(early.code).toBe('name_taken');
		expect(early.message).toBe(fresh.errorMessage('unknown'));
		expect(fresh.toApiError(new TypeError('Failed to fetch')).message).toBe(
			fresh.errorMessage('network')
		);

		// Once loaded, the same error object reads as its own sentence.
		await fresh.loadErrorCopy();
		expect(early.message).not.toBe(fresh.errorMessage('unknown'));
		expect(early.message).toBe(fresh.errorMessage('name_taken'));
	});

	it('loads once', () => {
		expect(loadErrorCopy()).toBe(loadErrorCopy());
	});

	it('an error follows the language it is read in', () => {
		const error = toApiError({ status: 403, code: 'forbidden', title: 'x' });
		const read = locales.map((locale) => withLocale(locale, () => error.message));
		expect(new Set(read).size).toBe(locales.length);
	});
});
