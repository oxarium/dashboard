import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
	api,
	draftApi,
	ApiError,
	onMfaSetupRequired,
	onSessionLost,
	unwrap,
	unwrapWithStatus
} from './client';

vi.mock('$app/env/public', () => ({ PUBLIC_API_URL: 'https://api.example.com' }));

type Call = { url: string; init: RequestInit };
let calls: Call[];
let answer: () => Response;

const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
	new Response(JSON.stringify(body), {
		status,
		headers: { 'Content-Type': 'application/json', ...headers }
	});

beforeEach(() => {
	calls = [];
	answer = () => json(200, {});
	vi.stubGlobal('fetch', (url: string, init: RequestInit) => {
		calls.push({ url, init });
		return Promise.resolve(answer());
	});
});
afterEach(() => {
	onSessionLost(() => {});
	onMfaSetupRequired(undefined);
	vi.unstubAllGlobals();
});

describe('request', () => {
	it('passes a cache mode on, and none by default', async () => {
		await draftApi.GET('/v1/status', { cache: 'no-store' });
		await draftApi.GET('/v1/status');
		expect(calls[0]?.init.cache).toBe('no-store');
		expect(calls[1]?.init).not.toHaveProperty('cache');
	});

	it('passes keepalive on, and none by default', async () => {
		await api.POST('/v1/approvals/{approval_id}/approve', {
			params: { path: { approval_id: 'a1' } },
			keepalive: true
		});
		await draftApi.GET('/v1/status');
		expect(calls[0]?.init.keepalive).toBe(true);
		expect(calls[1]?.init).not.toHaveProperty('keepalive');
	});

	it('fills in path parameters, encoded', async () => {
		await api.GET('/v1/projects/{project_id}', {
			params: { path: { project_id: 'a/b c?d' } }
		});
		expect(calls[0]?.url).toBe('https://api.example.com/v1/projects/a%2Fb%20c%3Fd');
		expect(calls[0]?.init.method).toBe('GET');
	});

	it('appends the query and leaves out what is undefined', async () => {
		await api.GET('/v1/workspaces/{workspace_id}/projects', {
			params: {
				path: { workspace_id: 'w1' },
				query: { limit: 50, cursor: undefined }
			}
		});
		expect(calls[0]?.url).toBe('https://api.example.com/v1/workspaces/w1/projects?limit=50');
	});

	it('sends header parameters next to its own headers', async () => {
		await draftApi.POST('/v1/workspaces/{workspace_id}/ledgers/{ledger}/adjust', {
			params: {
				path: { workspace_id: 'w1', ledger: 'credits' },
				header: { 'Idempotency-Key': 'key-12345678' }
			},
			body: { user_id: 'u1', direction: 'credit', amount: 5, reason: 'test' }
		});
		expect(calls[0]?.init.headers).toEqual({
			Accept: 'application/json',
			'Content-Type': 'application/json',
			'Idempotency-Key': 'key-12345678'
		});
	});

	it('encodes query values', async () => {
		await api.GET('/v1/workspaces/{workspace_id}/projects', {
			params: { path: { workspace_id: 'w1' }, query: { cursor: 'a&b=c d' } }
		});
		expect(new URL(calls[0]?.url ?? '').searchParams.get('cursor')).toBe('a&b=c d');
	});

	it('sends the session cookie and asks for JSON; no body, no content type', async () => {
		await api.GET('/v1/meta');
		const init = calls[0]?.init;
		expect(init?.credentials).toBe('include');
		expect(init?.headers).toEqual({ Accept: 'application/json' });
		expect(init?.body).toBeUndefined();
	});

	it('sends a body as JSON', async () => {
		await api.POST('/v1/auth/login', { body: { email: 'a@example.com', password: 'x' } });
		const init = calls[0]?.init;
		expect(init?.method).toBe('POST');
		expect(init?.headers).toEqual({
			Accept: 'application/json',
			'Content-Type': 'application/json'
		});
		expect(init?.body).toBe('{"email":"a@example.com","password":"x"}');
	});
});

describe('response', () => {
	it('gives the data of a 200', async () => {
		answer = () => json(200, { version: '0.3.0' });
		await expect(unwrap(api.GET('/v1/meta'))).resolves.toEqual({ version: '0.3.0' });
	});

	it('gives nothing for 204 and for an empty 202', async () => {
		answer = () => new Response(null, { status: 204 });
		await expect(unwrap(api.POST('/v1/auth/logout'))).resolves.toBeUndefined();
		answer = () => new Response('', { status: 202 });
		await expect(unwrapWithStatus(api.POST('/v1/auth/logout'))).resolves.toEqual({
			status: 202,
			data: undefined
		});
	});

	it('throws the problem of an error answer, with its code and fields', async () => {
		answer = () =>
			json(
				422,
				{
					type: 'about:blank',
					title: 'Invalid',
					status: 422,
					code: 'validation_failed',
					errors: [{ field: 'name', code: 'required' }]
				},
				{ 'x-request-id': 'req-1' }
			);
		const error = await unwrap(api.GET('/v1/meta')).catch((e: unknown) => e);
		expect(error).toBeInstanceOf(ApiError);
		expect(error).toMatchObject({ status: 422, code: 'validation_failed' });
		expect((error as ApiError).fields.name).toBeTruthy();
	});

	it('falls back to the status when the error is not JSON', async () => {
		answer = () => new Response('<html>Bad gateway</html>', { status: 502 });
		const error = await unwrap(api.GET('/v1/meta')).catch((e: unknown) => e);
		expect(error).toMatchObject({ status: 502 });
		expect(error).toBeInstanceOf(ApiError);
	});

	it('turns a failed fetch into a network error', async () => {
		vi.stubGlobal('fetch', () => Promise.reject(new TypeError('Failed to fetch')));
		await expect(unwrap(api.GET('/v1/meta'))).rejects.toMatchObject({ status: 0, code: 'network' });
	});
});

describe('session', () => {
	const problem = (status: number, code: string) => () =>
		json(status, { type: 'about:blank', title: code, status, code });

	it('says the session is gone on 401 unauthenticated or session_expired', async () => {
		const lost = vi.fn();
		onSessionLost(lost);
		answer = problem(401, 'session_expired');
		await expect(unwrap(api.GET('/v1/meta'))).rejects.toMatchObject({ code: 'session_expired' });
		answer = problem(401, 'unauthenticated');
		await expect(unwrap(api.GET('/v1/meta'))).rejects.toBeInstanceOf(ApiError);
		expect(lost).toHaveBeenCalledTimes(2);
	});

	it('does not for a wrong password, which is also a 401', async () => {
		const lost = vi.fn();
		onSessionLost(lost);
		answer = problem(401, 'invalid_credentials');
		await expect(unwrap(api.GET('/v1/meta'))).rejects.toBeInstanceOf(ApiError);
		expect(lost).not.toHaveBeenCalled();
	});

	it('asks for two-step setup on 403 mfa_setup_required, and the caller still gets the error', async () => {
		const setup = vi.fn();
		onMfaSetupRequired(setup);
		answer = problem(403, 'mfa_setup_required');
		await expect(unwrap(api.GET('/v1/meta'))).rejects.toMatchObject({ status: 403 });
		expect(setup).toHaveBeenCalledOnce();
		answer = problem(403, 'forbidden');
		await expect(unwrap(api.GET('/v1/meta'))).rejects.toBeInstanceOf(ApiError);
		expect(setup).toHaveBeenCalledOnce();
	});
});
