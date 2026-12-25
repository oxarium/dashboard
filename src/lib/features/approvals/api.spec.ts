import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { approve, reject } from './api';

vi.mock('$app/env/public', () => ({ PUBLIC_API_URL: 'https://api.example.com' }));

let calls: { url: string; init: RequestInit }[];

beforeEach(() => {
	calls = [];
	vi.stubGlobal('fetch', (url: string, init: RequestInit) => {
		calls.push({ url, init });
		return Promise.resolve(
			new Response(JSON.stringify({ id: 'a1', status: 'approved' }), {
				status: 200,
				headers: { 'Content-Type': 'application/json' }
			})
		);
	});
});
afterEach(() => vi.unstubAllGlobals());

describe('approvals', () => {
	it('sends a decision with keepalive, so leaving the page does not cancel it', async () => {
		await approve('a1');
		await reject('a1', '  not now ');
		expect(calls.map((c) => [c.url, c.init.method, c.init.keepalive])).toEqual([
			['https://api.example.com/v1/approvals/a1/approve', 'POST', true],
			['https://api.example.com/v1/approvals/a1/reject', 'POST', true]
		]);
		expect(JSON.parse(calls[1]?.init.body as string)).toEqual({ note: 'not now' });
	});
});
