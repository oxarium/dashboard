import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Deployment } from '#lib/features/compute/api.js';
import type { RepositoryLink } from '#lib/features/compute/deploys-api.js';
import { demoDb, uuid } from './db';
import { handle } from './handlers';

type Answer = {
	code?: string;
	errors?: { field: string; code: string }[];
	webhook_secret?: string | null;
	secret?: string;
	url?: string;
};

/** The demo's owner, in the project that has no repository and no service yet. */
function demo() {
	const db = demoDb();
	const account = db.accounts.find((one) => one.name.startsWith('Rani'))!;
	const at = new Date().toISOString();
	const session = {
		id: uuid(),
		account_id: account.id,
		created_at: at,
		last_seen_at: at,
		ip: '127.0.0.1',
		user_agent: 'vitest'
	};
	db.sessions.push(session);
	db.current_session = session.id;
	const project = db.projects.find((one) => one.name === 'Billing API')!;
	const env = db.environments.find(
		(one) => one.project_id === project.id && one.kind === 'production'
	)!;
	async function call<T>(method: string, path: string, body?: unknown) {
		const req = new Request(`http://localhost${path}`, {
			method,
			headers: body === undefined ? {} : { 'content-type': 'application/json' },
			body: body === undefined ? undefined : JSON.stringify(body)
		});
		const res = await handle(db, req, new URL(req.url));
		const text = await res.text();
		return { status: res.status, body: (text ? JSON.parse(text) : {}) as T & Answer };
	}
	const repository = `/v1/projects/${project.id}/repository`;
	return {
		link: (url: string, more: object = {}) =>
			call<RepositoryLink>('PUT', repository, { provider: 'git', url, ...more }),
		linked: async () => (await call<RepositoryLink>('GET', repository)).body,
		secret: () => call('POST', `${repository}/webhook-secret`),
		forget: () => call('DELETE', `${repository}/host-key`),
		deploy: (source: object = {}) =>
			call<Deployment>('POST', `/v1/environments/${env.id}/deployments`, {
				source: { type: 'git', ...source }
			}),
		deployment: async (id: string) => (await call<Deployment>('GET', `/v1/deployments/${id}`)).body,
		services: async () =>
			(await call<{ data: { name: string }[] }>('GET', `/v1/projects/${project.id}/services`)).body
				.data
	};
}

afterEach(() => vi.useRealTimers());

describe('a repository by its address in the mock', () => {
	it('keeps the key and the webhook of the same repository, and gives another one new ones', async () => {
		const at = demo();
		const first = await at.link('git@git.example.com:acme/shop.git');
		expect(first.body.git).toMatchObject({
			url: 'ssh://git@git.example.com/acme/shop',
			auth: 'key',
			host_key: null
		});
		expect(first.body.git?.public_key).toMatch(/^ssh-ed25519 \S+ oxarium-billing-api$/);
		expect(first.body.webhook_secret).toBeTruthy();

		const open = await at.link('https://git.example.com/acme/shop', { auth: 'key' });
		expect(open.body.git).toEqual(first.body.git);
		expect(open.body.webhook_secret).toBeNull();
		const other = await at.link('git@git.example.com:acme/blog.git');
		expect(other.body.git?.public_key).not.toBe(first.body.git?.public_key);
		expect(other.body.git?.webhook.url).not.toBe(first.body.git?.webhook.url);
	});

	it('refuses what the server refuses, field by field', async () => {
		const at = demo();
		const codes = async (url: string, more?: object) => (await at.link(url, more)).body.errors;
		expect(await codes('http://gitlab.com/acme/shop')).toEqual([
			{ field: 'url', code: 'invalid_format' }
		]);
		expect(await codes('https://gitlab.com/acme/shop', { auth: 'token' })).toEqual([
			{ field: 'token', code: 'required' }
		]);
		expect(await codes('https://git.example.com:8443/acme/shop', { auth: 'key' })).toEqual([
			{ field: 'url', code: 'ssh_address_required' }
		]);
	});

	it('builds the default branch, and learns its name, the commit and the server', async () => {
		vi.useFakeTimers({ toFake: ['Date'] });
		const at = demo();
		await at.link('git@git.example.com:acme/private-shop.git');
		const made = await at.deploy();
		expect(made.status).toBe(201);
		expect(made.body.git).toMatchObject({ sha: null, branch: null, author: null });
		vi.setSystemTime(Date.now() + 40_000);
		const done = await at.deployment(made.body.id);
		expect(done.status).toBe('ready');
		expect(done.git?.sha).toMatch(/^[0-9a-f]{40}$/);
		expect(done.git?.branch).toBe('main');
		expect((await at.services()).map((one) => one.name)).toEqual(['web']);

		const link = await at.linked();
		expect(link.production_branch).toBe('main');
		expect(link.git?.host_key?.learned).toBe(true);
		expect((await at.forget()).status).toBe(204);
		expect((await at.linked()).git?.host_key).toBeNull();
	});

	it('cannot read a private repository without a key', async () => {
		vi.useFakeTimers({ toFake: ['Date'] });
		const at = demo();
		await at.link('https://github.com/acme/private-shop');
		const made = await at.deploy();
		vi.setSystemTime(Date.now() + 40_000);
		const failed = await at.deployment(made.body.id);
		expect(failed).toMatchObject({ status: 'failed', status_message: 'source_fetch_failed' });
		expect(failed.status_detail).toContain('github.com');
		expect((await at.linked()).production_branch).toBeNull();

		await at.link('https://github.com/acme/private-shop', { auth: 'key' });
		const again = await at.deploy();
		vi.setSystemTime(Date.now() + 40_000);
		expect((await at.deployment(again.body.id)).status).toBe('ready');
	});

	it('shows a new webhook secret once', async () => {
		const at = demo();
		expect((await at.secret()).status).toBe(404);
		const { body } = await at.link('https://gitlab.com/acme/shop');
		const made = await at.secret();
		expect(made.body.url).toBe(body.git?.webhook.url);
		expect(made.body.secret).not.toBe(body.webhook_secret);
		expect(JSON.stringify(await at.linked())).not.toContain(made.body.secret);
	});
});
