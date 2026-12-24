import { describe, expect, it } from 'vitest';
import { demoDb, type MockDb } from './db';
import { handle } from './handlers';

type Body = Record<string, unknown>;

async function call(db: MockDb, method: string, path: string, body?: unknown) {
	const req = new Request(`http://localhost${path}`, {
		method,
		headers: body === undefined ? {} : { 'content-type': 'application/json' },
		body: body === undefined ? undefined : JSON.stringify(body)
	});
	const res = await handle(db, req, new URL(req.url));
	const text = await res.text();
	return { status: res.status, body: (text ? JSON.parse(text) : {}) as Body };
}

type Way = {
	key: string;
	protocol: string;
	extra_client_ids: string[];
	id_token_without_nonce: boolean;
	app_scopes: string[];
	app_tokens: boolean;
};

describe('mock providers for apps', () => {
	it('says which providers sign ID tokens, with everything off by default', async () => {
		const db = demoDb();
		const ws = db.workspaces[0].id;
		const ways = (await call(db, 'GET', `/v1/workspaces/${ws}/auth/providers`)).body.data as Way[];
		const of = (key: string) => ways.find((w) => w.key === key)!;
		expect(of('google').protocol).toBe('oidc');
		expect(of('apple').protocol).toBe('oidc');
		expect(of('github').protocol).toBe('oauth2');
		expect(of('google')).toMatchObject({
			extra_client_ids: [],
			id_token_without_nonce: false,
			app_scopes: [],
			app_tokens: false
		});
	});

	it('keeps the app fields, and the app client ids only for OIDC providers', async () => {
		const db = demoDb();
		const ws = db.workspaces[0].id;
		const path = (key: string) => `/v1/workspaces/${ws}/auth/providers/${key}`;
		const saved = await call(db, 'PUT', path('apple'), {
			extra_client_ids: ['com.acme.toko'],
			id_token_without_nonce: true,
			app_scopes: ['name'],
			app_tokens: true
		});
		expect(saved.status).toBe(200);
		expect(saved.body).toMatchObject({
			extra_client_ids: ['com.acme.toko'],
			id_token_without_nonce: true,
			app_scopes: ['name'],
			app_tokens: true
		});
		const github = await call(db, 'PUT', path('github'), { extra_client_ids: ['x'] });
		expect(github.status).toBe(422);
		const spaced = await call(db, 'PUT', path('github'), { app_scopes: ['read user'] });
		expect(spaced.status).toBe(422);
		const many = await call(db, 'PUT', path('github'), {
			app_scopes: Array.from({ length: 21 }, (_, i) => `s${i}`)
		});
		expect(many.status).toBe(422);
	});

	it("turns on a project's manual linking", async () => {
		const db = demoDb();
		const project = db.projects.find((p) => p.name === 'Storefront')!;
		const path = `/v1/projects/${project.id}/auth`;
		const before = (await call(db, 'GET', path)).body.api_auth as { manual_linking: boolean };
		expect(before.manual_linking).toBe(false);
		const after = await call(db, 'PATCH', path, { api_auth: { manual_linking: true } });
		expect(after.status).toBe(200);
		expect((after.body.api_auth as { manual_linking: boolean }).manual_linking).toBe(true);
	});
});
