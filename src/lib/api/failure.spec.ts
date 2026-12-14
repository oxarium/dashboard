import { describe, expect, it } from 'vitest';
import { ApiError } from './errors';
import { failureOf, parentPath, retryDelayMs, worthRetrying } from './failure';

const error = (status: number, code: string, retryAfterS?: number) =>
	new ApiError({
		status,
		code: code as ApiError['code'],
		problem: code,
		...(retryAfterS === undefined ? {} : { retryAfterS })
	});

describe('failureOf', () => {
	it('gives every failure one way forward', () => {
		expect(failureOf(error(0, 'network'))).toEqual({ way: 'retry', calm: true });
		expect(failureOf(error(500, 'internal'))).toEqual({ way: 'retry', calm: false });
		expect(failureOf(error(503, 'overloaded', 3))).toEqual({ way: 'wait', calm: true, waitS: 3 });
		expect(failureOf(error(503, 'overloaded'))).toEqual({ way: 'retry', calm: true });
		expect(failureOf(error(429, 'rate_limited', 170))).toEqual({
			way: 'wait',
			calm: true,
			waitS: 170
		});
		expect(failureOf(error(409, 'database_not_ready', 5))).toEqual({
			way: 'wait',
			calm: true,
			waitS: 5
		});
		expect(failureOf(error(409, 'compute_not_ready'))).toEqual({ way: 'retry', calm: true });
		expect(failureOf(error(403, 'forbidden'))).toEqual({ way: 'ask', calm: true });
		expect(failureOf(error(404, 'not_found'))).toEqual({ way: 'back', calm: true });
		expect(failureOf(error(401, 'session_expired'))).toEqual({ way: 'sign_in', calm: true });
		expect(failureOf(error(401, 'unauthenticated'))).toEqual({ way: 'sign_in', calm: true });
	});

	it('keeps a plain conflict, a wrong password and a blocked request as they are', () => {
		expect(failureOf(error(409, 'conflict'))).toEqual({ way: 'retry', calm: false });
		expect(failureOf(error(401, 'invalid_credentials'))).toEqual({ way: 'retry', calm: false });
		expect(failureOf(error(403, 'csrf_rejected'))).toEqual({ way: 'retry', calm: false });
		expect(failureOf(new Error('boom'))).toEqual({ way: 'retry', calm: false });
	});
});

describe('one silent try', () => {
	it('is for no answer while online and for a 5xx, once', () => {
		expect(worthRetrying(0, error(0, 'network'))).toBe(true);
		expect(worthRetrying(0, error(0, 'network'), false)).toBe(false);
		expect(worthRetrying(0, error(500, 'internal'))).toBe(true);
		expect(worthRetrying(1, error(500, 'internal'))).toBe(false);
		expect(worthRetrying(0, error(503, 'overloaded', 4))).toBe(true);
		expect(worthRetrying(0, error(503, 'overloaded', 60))).toBe(false);
	});

	it('is not for an answer that is final', () => {
		for (const [status, code] of [
			[403, 'forbidden'],
			[404, 'not_found'],
			[409, 'database_not_ready'],
			[429, 'rate_limited']
		] as const)
			expect(worthRetrying(0, error(status, code, 5))).toBe(false);
	});

	it('waits what the server asked, between a second and five', () => {
		expect(retryDelayMs(error(500, 'internal'))).toBe(1000);
		expect(retryDelayMs(error(503, 'overloaded', 3))).toBe(3000);
		expect(retryDelayMs(error(503, 'overloaded', 0))).toBe(1000);
		expect(retryDelayMs(error(503, 'overloaded', 90))).toBe(5000);
	});
});

describe('parentPath', () => {
	it('is the address one step up', () => {
		expect(parentPath('/w/acme/p/1/env/production/compute/services/api')).toBe(
			'/w/acme/p/1/env/production/compute/services'
		);
		expect(parentPath('/servers/databases/db1/')).toBe('/servers/databases');
		expect(parentPath('/w/acme/alerts')).toBe('/w/acme');
	});

	it('passes over steps that are not pages', () => {
		expect(parentPath('/w/acme/p/1/env/production/compute')).toBe('/w/acme/p/1');
		expect(parentPath('/w/acme/p/1')).toBe('/w/acme');
		expect(parentPath('/w/acme')).toBeUndefined();
		expect(parentPath('/servers')).toBeUndefined();
		expect(parentPath('/')).toBeUndefined();
	});
});
