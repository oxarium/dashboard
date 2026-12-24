import { describe, expect, it } from 'vitest';
import { demoDb, type MockDb } from './db';
import {
	documentOf,
	withoutProvider,
	withWay,
	type AuthDocument,
	type AuthDocumentUpdate
} from '#lib/features/enduser/providers.js';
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

type Provider = {
	key: string;
	enabled: boolean;
	protocol: string;
	extra_client_ids: string[];
	id_token_without_nonce: boolean;
	app_scopes: string[];
	app_tokens: boolean;
};

/** The workspace's sign-in, and a PUT of it changed as the console changes it (the whole of it). */
function signIn(db: MockDb) {
	const path = `/v1/workspaces/${db.workspaces[0].id}/auth`;
	const get = async () => (await call(db, 'GET', path)).body as unknown as AuthDocument;
	const put = async (edit: (doc: AuthDocumentUpdate) => AuthDocumentUpdate) =>
		call(db, 'PUT', path, edit(documentOf(await get())));
	return { get, put };
}

describe('mock providers for apps', () => {
	it('says which providers sign ID tokens, with everything off by default', async () => {
		const { get } = signIn(demoDb());
		const providers = (await get()).providers as Provider[];
		const of = (key: string) => providers.find((p) => p.key === key)!;
		// Google first, then the others by key, as the server lists them.
		expect(providers[0].key).toBe('google');
		expect(of('google').protocol).toBe('oidc');
		expect(of('github').protocol).toBe('oauth2');
		expect(of('google')).toMatchObject({
			extra_client_ids: [],
			id_token_without_nonce: false,
			app_scopes: [],
			app_tokens: false
		});
	});

	it('keeps the app fields, and the app client ids only for OIDC providers', async () => {
		const { get, put } = signIn(demoDb());
		const apps = {
			extra_client_ids: ['com.acme.toko'],
			id_token_without_nonce: true,
			app_scopes: ['name'],
			app_tokens: true
		};
		const saved = await put((doc) => withWay(doc, 'google', apps));
		expect(saved.status).toBe(200);
		const google = ((await get()).providers as Provider[]).find((p) => p.key === 'google');
		expect(google).toMatchObject({ ...apps, enabled: true });
		const github = await put((doc) => withWay(doc, 'github', { extra_client_ids: ['x'] }));
		expect(github.status).toBe(422);
		const spaced = await put((doc) => withWay(doc, 'github', { app_scopes: ['read user'] }));
		expect(spaced.status).toBe(422);
		const many = await put((doc) =>
			withWay(doc, 'github', { app_scopes: Array.from({ length: 21 }, (_, i) => `s${i}`) })
		);
		expect(many.status).toBe(422);
	});

	it('answers the PUT as the server does: a provider left out is removed, a field left out resets', async () => {
		const db = demoDb();
		const { get, put } = signIn(db);
		expect(((await get()).providers ?? []).some((p) => p.key === 'github')).toBe(true);
		// The console's whole document keeps everything else as it was.
		expect((await put((doc) => withoutProvider(doc, 'github'))).status).toBe(200);
		const after = await get();
		expect(after.providers?.map((p) => p.key)).not.toContain('github');
		expect(after.methods.google).toBe(true);
		expect(after.google.has_client_secret).toBe(true);
		// A bare PUT is a document of defaults: sign-in off, the instance's sender.
		const path = `/v1/workspaces/${db.workspaces[0].id}/auth`;
		expect((await call(db, 'PUT', path, {})).status).toBe(200);
		const bare = await get();
		expect(bare.enabled).toBe(false);
		expect(bare.sender.source).toBe('instance');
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
