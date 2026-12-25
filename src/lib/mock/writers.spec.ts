import { describe, expect, it } from 'vitest';
import { loadErrorCopy, toApiError } from '#lib/api/errors.js';
import { m } from '#lib/paraglide/messages.js';
import type { Attribute } from '#lib/features/enduser/api.js';
import { changedByText, keepsWriters, writersText } from '#lib/features/enduser/writers.js';
import { demoDb, uuid, type MockDb } from './db';
import { handle } from './handlers';

type Body = Record<string, unknown> & {
	code?: string;
	errors?: { field: string; code: string }[];
	data?: Attribute[];
	writers?: string[] | null;
};

async function call(
	db: MockDb,
	method: string,
	path: string,
	body?: unknown
): Promise<{ status: number; body: Body }> {
	const req = new Request(`http://localhost${path}`, {
		method,
		headers: body === undefined ? {} : { 'content-type': 'application/json' },
		body: body === undefined ? undefined : JSON.stringify(body)
	});
	const res = await handle(db, req, new URL(req.url));
	const text = await res.text();
	return { status: res.status, body: (text ? JSON.parse(text) : {}) as Body };
}

/** Signs in as a demo person (Rani is the owner). */
function as(db: MockDb, first: string): void {
	const account = db.accounts.find((a) => a.name.startsWith(first))!;
	account.mfa_enabled = true;
	const session = {
		id: uuid(),
		account_id: account.id,
		created_at: new Date().toISOString(),
		last_seen_at: new Date().toISOString(),
		ip: '127.0.0.1',
		user_agent: 'vitest'
	};
	db.sessions.push(session);
	db.current_session = session.id;
}

function setUp() {
	const db = demoDb();
	as(db, 'Rani');
	const storefront = db.projects.find((p) => p.name === 'Storefront')!;
	const ws = storefront.workspace_id;
	const projects = db.projects.filter((p) => p.workspace_id === ws);
	return { db, ws, storefront, projects };
}

const named = (id: string, label: string, extra: Partial<Attribute> = {}) =>
	({ scope: 'workspace', writers: [id], ...extra, name: label }) as Attribute;

describe('a shared attribute names who writes it', () => {
	it('starts with no project, takes a list and replaces it', async () => {
		const { db, ws, projects } = setUp();
		const made = await call(db, 'POST', `/v1/workspaces/${ws}/attributes`, {
			name: 'tier',
			type: 'string'
		});
		expect(made.status).toBe(201);
		expect(made.body.writers).toEqual([]);
		const id = made.body.id as string;
		const two = projects.slice(0, 2).map((p) => p.id);
		const changed = await call(db, 'PATCH', `/v1/attributes/${id}`, { writers: two });
		expect(changed.status).toBe(200);
		expect(changed.body.writers).toEqual([...two].sort());
		const cleared = await call(db, 'PATCH', `/v1/attributes/${id}`, { writers: [] });
		expect(cleared.body.writers).toEqual([]);
		// Left out, the list stays.
		await call(db, 'PATCH', `/v1/attributes/${id}`, { writers: two });
		const kept = await call(db, 'PATCH', `/v1/attributes/${id}`, { include_in_session: true });
		expect(kept.body.writers).toEqual([...two].sort());
	});

	it('refuses what the API refuses, at the field', async () => {
		const { db, ws, storefront, projects } = setUp();
		const post = (writers: unknown) =>
			call(db, 'POST', `/v1/workspaces/${ws}/attributes`, { name: 'x1', type: 'string', writers });
		const code = async (writers: unknown) => (await post(writers)).body.errors?.[0];
		expect(await code('all')).toEqual({ field: 'writers', code: 'invalid_type' });
		expect(await code(['nope'])).toEqual({ field: 'writers[0]', code: 'invalid_format' });
		expect(await code([projects[0].id, projects[0].id])).toEqual({
			field: 'writers',
			code: 'duplicate'
		});
		expect(await code([uuid()])).toEqual({ field: 'writers', code: 'unknown_project' });
		expect(await code(Array.from({ length: 501 }, () => uuid()))).toMatchObject({
			field: 'writers',
			code: 'too_many'
		});
		const own = await call(db, 'POST', `/v1/projects/${storefront.id}/attributes`, {
			name: 'x2',
			type: 'string',
			writers: []
		});
		expect(own.body.errors?.[0]).toEqual({ field: 'writers', code: 'not_allowed' });
	});

	it('a project sees its own attributes with no list and the shared ones with theirs', async () => {
		const { db, storefront } = setUp();
		const list = (await call(db, 'GET', `/v1/projects/${storefront.id}/attributes`)).body.data!;
		for (const a of list) {
			if (a.scope === 'project') expect(a.writers).toBeNull();
			else expect(Array.isArray(a.writers)).toBe(true);
		}
		expect(keepsWriters(list)).toBe(true);
	});
});

describe('writers in the console', () => {
	it('names at most two projects and counts the rest', () => {
		const names = new Map([
			['a', 'Storefront'],
			['b', 'Checkout'],
			['c', 'Search'],
			['d', 'Blog']
		]);
		expect(writersText(named('a', 'plan'), names)).toEqual({
			shown: 'Storefront',
			all: 'Storefront'
		});
		const four = writersText(named('a', 'plan', { writers: ['a', 'b', 'c', 'd'] }), names)!;
		expect(four.shown).toBe(`Storefront, Checkout ${m.enduser_attr_writers_more({ count: 2 })}`);
		expect(four.all).toBe('Storefront, Checkout, Search, Blog');
	});

	it('says people in the console write it when no project does', () => {
		expect(writersText(named('a', 'plan', { writers: [] }), new Map())?.shown).toBe(
			m.enduser_attr_written_console()
		);
	});

	it('shows nothing for a project attribute or an older control plane', () => {
		expect(writersText(named('a', 'x', { scope: 'project', writers: null }), new Map())).toBeNull();
		expect(writersText(named('a', 'x', { writers: undefined }), new Map())).toBeNull();
		const older = [{ scope: 'workspace' } as Attribute, { scope: 'project' } as Attribute];
		expect(keepsWriters(older)).toBe(false);
		expect(keepsWriters([])).toBe(true);
	});

	it('says in one cell who changes it', () => {
		const names = new Map([
			['a', 'Storefront'],
			['b', 'Checkout'],
			['c', 'Search']
		]);
		const of = (extra: Partial<Attribute>) =>
			changedByText({ scope: 'workspace', writable_by: 'backend', writers: [], ...extra }, names)
				.shown;
		expect(of({ scope: 'project', writers: null })).toBe(m.enduser_attr_writable_backend());
		expect(of({ scope: 'project', writers: null, writable_by: 'user' })).toBe(
			m.enduser_attr_writable_user()
		);
		expect(of({ writers: ['a', 'b', 'c'] })).toBe(
			`Storefront, Checkout ${m.enduser_attr_writers_more({ count: 1 })}`
		);
		expect(of({ writers: ['a'], writable_by: 'user' })).toBe(
			m.enduser_attr_writers_and_user({ projects: 'Storefront' })
		);
		expect(of({ writers: [] })).toBe(m.enduser_attr_written_console());
		expect(of({ writers: [], writable_by: 'user' })).toBe(m.enduser_attr_written_console());
		// An older control plane: as before.
		expect(of({ writers: undefined })).toBe(m.enduser_attr_writable_backend());
	});

	it("has the field's own sentences for the API's codes", async () => {
		await loadErrorCopy();
		const error = toApiError({
			status: 422,
			code: 'validation_failed',
			title: 'Invalid',
			errors: [{ field: 'writers', code: 'unknown_project', message: 'x' }]
		});
		expect(error.fields.writers).toBe(m.field_writers_unknown());
		const item = toApiError({
			status: 422,
			code: 'validation_failed',
			title: 'Invalid',
			errors: [{ field: 'writers[3]', code: 'invalid_format', message: 'x' }]
		});
		expect(item.fields.writers).toBe(m.field_writers_invalid());
		for (const [code, text] of [
			['duplicate', m.field_writers_duplicate()],
			['too_many', m.field_writers_too_many()],
			['invalid_type', m.field_writers_invalid()],
			['not_allowed', m.field_writers_not_allowed()]
		] as const) {
			const e = toApiError({
				status: 422,
				code: 'validation_failed',
				title: 'Invalid',
				errors: [{ field: 'writers', code, message: 'x' }]
			});
			expect(e.fields.writers, code).toBe(text);
		}
	});
});
