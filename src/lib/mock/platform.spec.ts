import { describe, expect, it } from 'vitest';
import { cloudDb, demoDb, uuid, type MockDb } from './db';
import { handle } from './handlers';
import { monthOf } from './platform';

type Body = Record<string, unknown> & { code?: string; data?: Record<string, unknown>[] };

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

describe('mock platform billing', () => {
	it('counts months in WIB', () => {
		expect(monthOf(Date.parse('2026-11-30T16:59:59Z'))).toBe('2026-11');
		expect(monthOf(Date.parse('2026-11-30T17:00:00Z'))).toBe('2026-12');
	});

	it('offers Free and Pro, and changes the plan down next month, for owners only', async () => {
		const db = demoDb();
		const ws = db.workspaces[0].id;
		const path = `/v1/workspaces/${ws}/plan`;

		as(db, 'Budi');
		const seen = await call(db, 'GET', path);
		expect(seen.status).toBe(200);
		expect((seen.body.plan as { plan: string }).plan).toBe('pro');
		// `team` is hidden: only Free and Pro are offered.
		expect((seen.body.choices as { plan: string }[]).map((p) => p.plan)).toEqual(['free', 'pro']);
		expect((await call(db, 'POST', path, { plan: 'free' })).status).toBe(403);
		expect((await call(db, 'GET', `/v1/workspaces/${ws}/invoices`)).status).toBe(403);

		as(db, 'Rani');
		expect((await call(db, 'POST', path, { plan: 'enterprise' })).status).toBe(422);
		expect((await call(db, 'POST', path, { plan: 'team' })).status).toBe(422);
		const down = await call(db, 'POST', path, { plan: 'free' });
		expect((down.body.plan as { plan: string }).plan).toBe('pro');
		expect((down.body.pending as { plan: string }).plan).toBe('free');
		expect(db.audit[0].action).toBe('workspace.plan_change_scheduled');
		// Choosing the current plan withdraws the change.
		const kept = await call(db, 'POST', path, { plan: 'pro' });
		expect(kept.body.pending).toBeNull();
	});

	it('prices a cloud workspace in its currency and asks for a transfer with a unique code', async () => {
		const db = cloudDb();
		as(db, 'Rani');
		const plans = await call(db, 'GET', '/v1/plans');
		const pro = plans.body.data!.find((p) => p.plan === 'pro')!;
		expect(pro.prices).toEqual({ IDR: 60_000, USD: 2_000 });

		const unknown = await call(db, 'POST', '/v1/workspaces', {
			name: 'Toko',
			plan: 'pro',
			currency: 'EUR'
		});
		expect(unknown.status).toBe(422);
		const made = await call(db, 'POST', '/v1/workspaces', {
			name: 'Toko',
			plan: 'pro',
			currency: 'USD'
		});
		expect(made.status).toBe(201);
		expect(made.body.currency).toBe('USD');
		type Checkout = {
			amount: number;
			currency: string;
			amount_idr?: number;
			manual: { unique_code: number; transfer_amount: number; status: string };
		};
		const checkout = made.body.checkout as Checkout;
		expect(checkout).toMatchObject({ amount: 2_000, currency: 'USD' });
		// The deprecated copy is there only while the currency is IDR.
		expect(checkout.amount_idr).toBeUndefined();
		expect(checkout.manual.unique_code).toBeGreaterThanOrEqual(1);
		expect(checkout.manual.unique_code).toBeLessThanOrEqual(99);
		expect(checkout.manual.transfer_amount).toBe(2_000 + checkout.manual.unique_code);

		const id = made.body.id as string;
		const view = await call(db, 'GET', `/v1/workspaces/${id}/plan`);
		expect(view.body).toMatchObject({ status: 'pending_payment', currency: 'USD' });
		// Until it is paid the plan in force is Free; what is due names the plan paid for.
		expect(view.body.plan).toMatchObject({ plan: 'free' });
		expect(view.body.due).toMatchObject({
			purpose: 'creation',
			plan: 'pro',
			amount: 2_000,
			currency: 'USD'
		});
		// The overview's numbers say the workspace's status.
		expect((await call(db, 'GET', `/v1/workspaces/${id}/summary`)).body.status).toBe(
			'pending_payment'
		);

		// Until the first payment the owner may change the currency: what is due is asked again.
		const changed = await call(db, 'PATCH', `/v1/workspaces/${id}`, { currency: 'IDR' });
		expect(changed.body.currency).toBe('IDR');
		const again = await call(db, 'GET', `/v1/workspaces/${id}/plan`);
		expect(again.body.due).toMatchObject({ amount: 60_000, currency: 'IDR', amount_idr: 60_000 });
		const code = (again.body.due as { checkout: Checkout }).checkout.manual.unique_code;
		expect(code).toBeGreaterThanOrEqual(1);
		expect(code).toBeLessThanOrEqual(999);

		// A proof is a picture or a PDF of at most 5 MiB; then the payment waits for review.
		const proof = (body: unknown) =>
			call(db, 'POST', `/v1/workspaces/${id}/plan/checkout/proof`, body);
		expect((await proof({ name: 'a.txt', content_type: 'text/plain', size: 10 })).status).toBe(422);
		expect(
			(await proof({ name: 'a.png', content_type: 'image/png', size: 6 * 1024 ** 2 })).status
		).toBe(422);
		const sent = await proof({ name: 'bukti.png', content_type: 'image/png', size: 2048 });
		expect((sent.body.manual as Checkout['manual']).status).toBe('awaiting_review');
		expect((await call(db, 'GET', `/v1/workspaces/${id}/plan`)).body.status).toBe(
			'pending_payment'
		);

		// Reviewed and paid: the plan starts, and the currency is fixed for the owner.
		const entry = db.cloud!.unpaid[id];
		entry.checkout.manual!.proof_at = new Date(Date.now() - 60_000).toISOString();
		const paid = await call(db, 'GET', `/v1/workspaces/${id}/plan`);
		expect(paid.body).toMatchObject({ status: 'active', currency: 'IDR', due: null });
		// Its invoice is in the currency it was paid in, with the IDR copy beside it.
		const invoices = (await call(db, 'GET', `/v1/workspaces/${id}/invoices`)).body.data!;
		expect(invoices[0]).toMatchObject({ currency: 'IDR', total: 60_000, total_idr: 60_000 });
		expect((await call(db, 'GET', `/v1/workspaces/${id}/summary`)).body.status).toBe('active');
		expect((await call(db, 'PATCH', `/v1/workspaces/${id}`, { currency: 'USD' })).status).toBe(409);
		// A workspace keeps its name when only the currency is asked for, and the other way round.
		const renamed = await call(db, 'PATCH', `/v1/workspaces/${id}`, { name: 'Toko Dua' });
		expect(renamed.body).toMatchObject({ name: 'Toko Dua', currency: 'IDR' });
	});

	it('runs a cloud service on a compute size; a larger one starts when it is paid', async () => {
		const db = cloudDb();
		as(db, 'Rani');
		const acme = db.workspaces[0].id;
		expect((await call(db, 'GET', `/v1/workspaces/${acme}/plan`)).body.plan).toMatchObject({
			plan: 'pro'
		});
		const project = db.projects.find((p) => p.name === 'Storefront')!;
		const api = db.compute![project.id].runtimes.find(
			(r) => r.service_name === 'api' && r.deployment_id !== null
		)!;
		const path = `/v1/environments/${api.environment_id}/services/${api.service_id}`;
		const shown = async () => (await call(db, 'GET', path)).body;
		// The service is on a size of the catalogue; numbers of its own are not taken.
		expect(await shown()).toMatchObject({ size: 'nano', size_pending: null });
		const numbers = { resources: { cpu_millis: 2_000, memory_bytes: 2 * 1024 ** 3 } };
		expect((await call(db, 'PATCH', path, numbers)).body.code).toBe('not_supported');
		expect((await call(db, 'PATCH', path, { size: 'huge' })).status).toBe(422);

		// What the plan includes applies at once, and the numbers follow the size.
		const included = await call(db, 'PATCH', path, { size: 'micro' });
		expect(included.body).toMatchObject({ size: 'micro', size_pending: null });
		expect((included.body.resources as { memory_bytes: number }).memory_bytes).toBe(1024 ** 3);

		// An add-on waits: the service stays as it is and the workspace's plan says what is due.
		const larger = await call(db, 'PATCH', path, { size: 'small' });
		expect(larger.body).toMatchObject({ size: 'micro', size_pending: 'small' });
		const plan = async () => (await call(db, 'GET', `/v1/workspaces/${acme}/plan`)).body;
		const due = (await plan()).due as Record<string, unknown>;
		expect(due).toMatchObject({ purpose: 'add_on', amount: 50_000, currency: 'IDR' });
		expect(due).not.toHaveProperty('plan');

		// The transfer's proof, reviewed: the service runs on the larger size.
		const proof = { name: 'bukti.png', content_type: 'image/png', size: 2048 };
		expect(
			(await call(db, 'POST', `/v1/workspaces/${acme}/plan/checkout/proof`, proof)).status
		).toBe(200);
		db.cloud!.addons![acme].checkout.manual!.proof_at = new Date(Date.now() - 60_000).toISOString();
		expect((await plan()).due).toBeNull();
		expect(await shown()).toMatchObject({ size: 'small', size_pending: null });

		// Without platform billing a service has no size, and none can be set.
		const own = demoDb();
		as(own, 'Rani');
		const theirs = Object.values(own.compute!)
			.flatMap((state) => state.runtimes)
			.find((r) => r.service_name === 'api' && r.deployment_id !== null)!;
		const there = `/v1/environments/${theirs.environment_id}/services/${theirs.service_id}`;
		expect((await call(own, 'GET', there)).body.size ?? null).toBeNull();
		expect((await call(own, 'PATCH', there, { size: 'micro' })).body.code).toBe('not_supported');
	});

	it('gives a self-hosted service no plan limits, only the room its servers have', async () => {
		const db = demoDb();
		as(db, 'Rani');
		const runtime = Object.values(db.compute!)
			.flatMap((state) => state.runtimes)
			.find(
				(r) =>
					r.tier === 'free' && (r.kind === 'web' || r.kind === 'api') && r.deployment_id !== null
			)!;
		const path = `/v1/environments/${runtime.environment_id}/services/${runtime.service_id}`;
		const resources = (memory_bytes: number) => ({
			resources: { cpu_millis: runtime.resources.cpu_millis, memory_bytes }
		});

		// On the free tier, yet more than one instance, more memory and never sleeping save.
		const grown = await call(db, 'PATCH', path, { replicas: 2, sleep_after_s: null });
		expect(grown.body).toMatchObject({ replicas: 2, sleep_after_s: null });
		expect((await call(db, 'PATCH', path, resources(1024 ** 3))).status).toBe(200);

		// Beyond 8 GiB is out of range; more than a server has room for says how much.
		const huge = await call(db, 'PATCH', path, resources(9 * 1024 ** 3));
		expect(JSON.stringify(huge.body)).toContain('out_of_range');
		const many = await call(db, 'PATCH', path, { replicas: 10, ...resources(8 * 1024 ** 3) });
		const [item] = many.body.errors as { field: string; limit: number }[];
		expect(item).toMatchObject({ code: 'does_not_fit', resource: 'memory' });
		// Ten of today's 1 GiB fit: the size is too big (at least today's 1 GiB); else the number
		// (at least today's 2, at most 10).
		if (item?.field === 'replicas') {
			expect([item.limit >= 2, item.limit <= 10]).toEqual([true, true]);
		} else {
			expect(item?.field).toBe('resources.memory_bytes');
			const limit = item?.limit ?? 0;
			expect([limit >= 1024 ** 3, limit < 8 * 1024 ** 3]).toEqual([true, true]);
		}
		expect(many.body.detail).toMatch(/no room for \d+ MiB more for this service/);
		expect((await call(db, 'PATCH', path, { replicas: 11 })).status).toBe(422);
		expect((await call(db, 'GET', path)).body).toMatchObject({ replicas: 2 });
	});

	it('lets an account run two Free projects, and a third once one is paused', async () => {
		const db = cloudDb();
		as(db, 'Rani');
		const acme = db.workspaces[0].id;
		const services = (name: string) => {
			const project = db.projects.find((p) => p.name === name)!;
			return db.compute![project.id].runtimes.filter((r) => r.deployment_id !== null);
		};
		const act = (runtime: { environment_id: string; service_id: string }, what: string) =>
			call(
				db,
				'POST',
				`/v1/environments/${runtime.environment_id}/services/${runtime.service_id}/${what}`
			);
		const search = services('Search');
		for (const runtime of search) expect((await act(runtime, 'pause')).body.status).toBe('paused');

		// On Pro nothing is counted: a paused service resumes.
		expect((await act(search[0], 'resume')).status).toBe(200);
		expect((await act(search[0], 'pause')).status).toBe(200);

		// On Free, Storefront and Checkout run: Search is the third and is refused, with their names.
		db.platform!.periods[acme] = [{ plan: 'free', starts_at: db.workspaces[0].created_at }];
		const refused = await act(search[0], 'resume');
		expect(refused.status).toBe(409);
		expect(refused.body.code).toBe('free_active_limit');
		expect(refused.body.detail).toContain('Acme / Storefront');
		expect(refused.body.detail).toContain('Acme / Checkout');
		// A deployment would start it too, and is refused the same way.
		const deploy = await call(
			db,
			'POST',
			`/v1/environments/${search[0].environment_id}/deployments`,
			{
				source: { type: 'image', services: [] }
			}
		);
		expect(deploy.body.code).toBe('free_active_limit');
		// A project that already runs is never refused.
		const storefront = services('Storefront');
		expect((await act(storefront[0], 'pause')).status).toBe(200);
		expect((await act(storefront[0], 'resume')).status).toBe(200);

		// A project runs while a database of it is not paused: Checkout's services alone do not
		// free its place, its databases must be paused too.
		for (const runtime of services('Checkout')) await act(runtime, 'pause');
		expect((await act(search[0], 'resume')).status).toBe(409);
		const checkout = db.projects.find((p) => p.name === 'Checkout')!;
		const databases = db.databases.filter((d) => d.project_id === checkout.id);
		expect(databases.length).toBeGreaterThan(0);
		for (const database of databases) {
			// One that is busy or broken cannot be paused: here they are all ready.
			database.status = 'ready';
			const paused = await call(db, 'POST', `/v1/databases/${database.id}/archive`);
			expect(paused.body.status).toBe('archived');
		}
		expect((await act(search[0], 'resume')).status).toBe(200);
		// Now Storefront and Search run: Checkout's database is the third and stays paused.
		const back = await call(db, 'POST', `/v1/databases/${databases[0].id}/unarchive`);
		expect(back.body.code).toBe('free_active_limit');
	});

	it('meters usage, prices it on the plan and keeps the invoices', async () => {
		const db = demoDb();
		const ws = db.workspaces[0].id;
		as(db, 'Rani');
		const usage = await call(db, 'GET', `/v1/workspaces/${ws}/usage`);
		expect(usage.status).toBe(200);
		const lines = usage.body.lines as { kind: string; amount_idr: number }[];
		expect(lines[0]?.kind).toBe('plan');
		expect(usage.body.total_idr).toBe(lines.reduce((sum, line) => sum + line.amount_idr, 0));
		expect((usage.body.projects as unknown[]).length).toBeGreaterThan(0);
		expect((await call(db, 'GET', `/v1/workspaces/${ws}/usage?month=2999-01`)).status).toBe(422);

		const invoices = await call(db, 'GET', `/v1/workspaces/${ws}/invoices`);
		const invoice = invoices.body.data![0];
		expect(invoice.status).toBe('paid');
		const voided = await call(
			db,
			'POST',
			`/v1/admin/platform-invoices/${String(invoice.id)}/void`,
			{
				reason: 'test'
			}
		);
		expect(voided.status).toBe(409);
	});
});
