import { expect, test, type Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { request } from 'node:https';
import { totp } from '../e2e/totp';
import { startWalk, type Walk } from '../e2e-integration/walk';
import { AUTH_ADDRESS, AUTH_DOMAIN, authorizeUrl, pkce } from './enduser';

/**
 * The dashboard on a stack with nodes (../node `dev/int-stack.sh up` with INT_APPS=1
 * INT_SIGNIN=1 INT_BILLING=1 and the dashboard's overlay): everything the control plane alone
 * cannot show. A service that runs and logs, a deployment that succeeds, a ready database with
 * a table, sign-in with end users, a paid subscription through the Xendit stand-in, a ledger.
 * Each screen and action is one row of the report, as in `e2e-integration/screens.walk.ts`.
 *
 *   WALK=1 scripts/int-stack-e2e.sh
 *
 * It can run again on the same stack: every run makes its own project, users and ledger.
 */
const CREDS = process.env.INT_CREDS ?? '../node/dev/.integration/admin.json';
const NODE_DIR = process.env.INT_NODE_DIR ?? '../node';
const REGISTRY = process.env.INT_REGISTRY ?? 'http://127.0.0.1:5590';
const XENDIT = process.env.INT_XENDIT ?? 'http://127.0.0.1:5593';
const REPORT = process.env.WALK_REPORT ?? 'test-results/live-walk.json';
const SHOTS = process.env.WALK_SHOTS ?? '';
const STAMP = Date.now().toString(36);
const NAME = `Live ${STAMP}`;
const USERS = [`ana.${STAMP}@example.com`, `budi.${STAMP}@example.com`];
const PASSWORD = 'Kopi-Tubruk-Pagi-77';

test.describe.configure({ mode: 'serial' });
test.setTimeout(900_000);

let page: Page;
let walk: Walk;
let features: string[] = [];
const ws = { id: '', slug: '' };
const made = {
	project: '',
	projectId: '',
	envId: '',
	serviceId: '',
	deploymentId: '',
	databaseId: '',
	clientId: '',
	connection: '',
	userIds: [] as string[]
};
const timings: Record<string, number> = {};

test.beforeAll(async ({ browser }) => {
	const context = await browser.newContext({ locale: 'en-US', ignoreHTTPSErrors: true });
	await context.addInitScript(() => localStorage.setItem('locale', 'en'));
	page = await context.newPage();
	page.setDefaultTimeout(10_000);
	walk = startWalk(page, { shots: SHOTS });
});

const save = () =>
	walk.save(REPORT, { features, timings, made: { ...made, userIds: made.userIds.length } });
// After every part: a run that is cut short still leaves its rows.
test.afterEach(save);
test.afterAll(async () => {
	save();
	await page.context().close();
});

const screen: Walk['screen'] = (...args) => walk.screen(...args);
const action: Walk['action'] = (...args) => walk.action(...args);
const shot: Walk['shot'] = (...args) => walk.shot(...args);
const api = <T>(...args: Parameters<Walk['api']>) => walk.api<T>(...args);
const details = () => page.getByRole('complementary', { name: 'Details' });

/** Asks again until `done` says so; the seconds it took, or a throw after `seconds`. */
async function until<T>(
	what: string,
	seconds: number,
	ask: () => Promise<T>,
	done: (answer: T) => boolean
) {
	const started = Date.now();
	for (;;) {
		const answer = await ask();
		if (done(answer)) {
			timings[what] = Math.round((Date.now() - started) / 1000);
			return answer;
		}
		if (Date.now() - started > seconds * 1000)
			throw new Error(
				`${what}: not within ${seconds} s, last ${JSON.stringify(answer).slice(0, 300)}`
			);
		await page.waitForTimeout(2_000);
	}
}

/** A request to the sign-in host on the edge, from Node; its certificate is the stack's own. */
function edge(
	host: string,
	method: string,
	path: string,
	options: { headers?: Record<string, string>; body?: string } = {}
): Promise<{ status: number; body: string; location?: string }> {
	const [address, port] = AUTH_ADDRESS.split(':');
	return new Promise((resolve, reject) => {
		const req = request(
			{
				host: address,
				port: Number(port),
				servername: host,
				path,
				method,
				rejectUnauthorized: false,
				headers: {
					host,
					...(options.body === undefined
						? {}
						: { 'content-length': String(Buffer.byteLength(options.body)) }),
					...options.headers
				}
			},
			(res) => {
				let body = '';
				res.on('data', (chunk: Buffer) => (body += chunk.toString()));
				res.on('end', () =>
					resolve({ status: res.statusCode ?? 0, body, location: res.headers.location })
				);
			}
		);
		req.on('error', reject);
		req.end(options.body);
	});
}

/** The newest mail to an address: the backend writes mail to files, `int-mail.sh` reads them. */
async function mailedCode(email: string) {
	for (let tries = 0; tries < 20; tries++) {
		try {
			const raw = execFileSync(`${NODE_DIR}/dev/int-mail.sh`, [email], {
				encoding: 'utf8',
				stdio: ['ignore', 'pipe', 'ignore']
			});
			// The body is base64; the subject carries the code too.
			const code = /^Subject: .*\b(\d{6})\s*$/m.exec(raw)?.[1];
			if (code) return code;
		} catch {
			// No mail yet.
		}
		await page.waitForTimeout(1_500);
	}
	throw new Error(`no code mailed to ${email}`);
}

test('sign in as the operator', async () => {
	const creds = JSON.parse(readFileSync(CREDS, 'utf8')) as {
		email: string;
		password: string;
		totp_secret?: string;
	};
	await page.goto('/login');
	await page.getByLabel('Email').fill(creds.email);
	await page.getByLabel('Password', { exact: true }).fill(creds.password);
	await page.getByRole('button', { name: 'Sign in' }).click();
	if (creds.totp_secret) {
		const field = page.getByLabel('Code from your authenticator app');
		await expect(field).toBeVisible();
		// Six digits submit on their own.
		await field.fill(totp(creds.totp_secret).code);
	}
	await expect(page).toHaveURL(/\/w\/[^/]+$/, { timeout: 20_000 });
	ws.slug = new URL(page.url()).pathname.split('/')[2]!;
	const me = await api<{ workspaces: { id: string; slug: string }[] }>('/v1/me');
	ws.id = me.body.workspaces.find((w) => w.slug === ws.slug)!.id;
	features = (await api<{ features: string[] }>('/v1/meta')).body.features;
	console.info('FEATURES', features.join(' '));
});

test('a project, a service that runs, a database that is ready', async () => {
	const workspace = `/w/${ws.slug}`;
	await screen('Workspace', 'Projects', `${workspace}/projects`);
	await action('Workspace', 'Create a project', async () => {
		await page.getByRole('button', { name: 'Create project' }).first().click();
		const dialog = page.getByRole('dialog');
		await dialog.getByLabel('Name').fill(NAME);
		await dialog.getByRole('button', { name: 'Create project' }).click();
		await expect(page).toHaveURL(/\/p\/[^/]+$/);
	});
	made.project = new URL(page.url()).pathname;
	made.projectId = made.project.split('/').at(-1)!;
	const envs = await api<{ data: { id: string; name: string }[] }>(
		`/v1/projects/${made.projectId}/environments`
	);
	made.envId = envs.body.data.find((env) => env.name === 'production')!.id;

	// The image `up` pushed to the stack's registry: a small static server.
	const head = await fetch(`${REGISTRY}/v2/oxarium/static/manifests/1`, {
		method: 'HEAD',
		headers: {
			accept:
				'application/vnd.oci.image.index.v1+json, application/vnd.docker.distribution.manifest.list.v2+json, application/vnd.oci.image.manifest.v1+json, application/vnd.docker.distribution.manifest.v2+json'
		}
	});
	const digest = head.headers.get('docker-content-digest');
	expect(digest, 'digest of oxarium/static:1 in the registry').toMatch(/^sha256:/);

	const database = `${made.project}/env/production/database`;
	await screen('Database', 'Overview (none yet)', database);
	await action('Database', 'Create the database', async () => {
		await page.getByRole('button', { name: 'Create database' }).click();
		await expect(page.getByTestId('db-progress')).toBeVisible();
	});

	const from = walk.mark();
	const service = await api<{ id: string }>(`/v1/projects/${made.projectId}/services`, {
		method: 'POST',
		body: { name: 'web', kind: 'web' }
	});
	made.serviceId = service.body.id;
	const deployment = await api<{ id: string }>(`/v1/environments/${made.envId}/deployments`, {
		method: 'POST',
		body: { source: { type: 'images', images: { web: `registry:5000/oxarium/static@${digest}` } } }
	});
	made.deploymentId = deployment.body.id;
	let note = `service ${service.status}, deployment ${deployment.status}`;
	let ok = service.status < 300 && deployment.status < 300;
	try {
		const done = await until(
			'deployment ready',
			300,
			() =>
				api<{ status: string; status_message?: string }>(`/v1/deployments/${made.deploymentId}`),
			(d) => ['ready', 'failed', 'canceled', 'superseded'].includes(d.body.status)
		);
		ok &&= done.body.status === 'ready';
		note += `; deployment ${done.body.status} after ${timings['deployment ready']} s`;
		await until(
			'service running',
			120,
			() => api<{ data: { status: string }[] }>(`/v1/environments/${made.envId}/services`),
			(s) => s.body.data.some((one) => one.status === 'running')
		);
		note += `; running after ${timings['service running']} s more`;
	} catch (error) {
		ok = false;
		note += `; ${String(error).slice(0, 300)}`;
	}
	const seen = await walk.since(from);
	walk.rows.push({
		area: 'Compute',
		what: 'Deploy an image through the API and wait until it runs',
		kind: 'action',
		path: '',
		result: ok && !seen.requests.length ? 'OK' : 'broken',
		...seen,
		note
	});

	// The database page shows the progress by itself; the API says when it is ready.
	await action('Database', 'The database becomes ready', async () => {
		const db = await until(
			'database ready',
			300,
			() => api<{ id?: string; status?: string }>(`/v1/environments/${made.envId}/database`),
			(d) => d.body?.status === 'ready' || d.body?.status === 'failed'
		);
		made.databaseId = db.body.id ?? '';
		expect(db.body.status).toBe('ready');
		for (const sql of [
			'CREATE TABLE items (id int PRIMARY KEY, name text NOT NULL, price int NOT NULL)',
			"INSERT INTO items SELECT n, 'Item ' || n, n * 1000 FROM generate_series(1, 25) AS n"
		]) {
			const answer = await api(`/v1/databases/${made.databaseId}/query`, {
				method: 'POST',
				body: { sql, read_only: false, timeout_ms: 60_000 }
			});
			expect(answer.status, sql).toBeLessThan(300);
		}
	});
});

test('sign-in on, two end users through the hosted pages', async ({ browser }) => {
	const workspace = `/w/${ws.slug}`;
	await screen('Workspace', 'Sign-in', `${workspace}/sign-in`);
	const turnOn = page.getByRole('button', { name: 'Turn on sign-in' });
	if (await turnOn.isVisible())
		await action('Workspace', 'Turn on sign-in', async () => {
			await turnOn.click();
			await expect(page.getByText('Sign-in is on')).toBeVisible();
		});
	await action('Workspace', 'The sign-in pages become ready', async () => {
		const auth = await until(
			'sign-in ready',
			300,
			() => api<{ state?: string; state_reason?: string }>(`/v1/workspaces/${ws.id}/auth`),
			(a) => a.body.state === 'ready' || a.body.state === 'failed'
		);
		expect(auth.body.state, auth.body.state_reason).toBe('ready');
		await page.reload();
		await expect(page.getByTestId('sign-in-state').first()).toContainText('Ready');
	});
	// Sign-up is open and by password or a mailed code, whatever an earlier run left.
	const opened = await api(`/v1/workspaces/${ws.id}/auth`, {
		method: 'PUT',
		body: { enabled: true, signup: 'open', methods: { password: true, email_code: true } }
	});
	expect(opened.status, 'open sign-up').toBeLessThan(300);
	await screen('Workspace', 'Sign-in (on, ready)', `${workspace}/sign-in`);
	await shot('workspace-sign-in');

	const client = await api<{ oidc?: { client_id?: string } }>(
		`/v1/projects/${made.projectId}/auth`,
		{ method: 'PATCH', body: { redirect_uris: ['http://127.0.0.1:9999/callback'] } }
	);
	made.clientId = client.body.oidc?.client_id ?? '';
	expect(made.clientId, 'client id of the project').not.toBe('');

	const host = `${ws.slug}.${AUTH_DOMAIN}`;
	for (const email of USERS) {
		const from = walk.mark();
		let note = '';
		let ok = true;
		const context = await browser.newContext({ locale: 'en-US', ignoreHTTPSErrors: true });
		const visitor = await context.newPage();
		visitor.setDefaultTimeout(15_000);
		try {
			await visitor.goto(authorizeUrl(host, made.clientId, pkce().challenge, 'walk'));
			await visitor.getByRole('link', { name: 'Create an account' }).click();
			await visitor.getByLabel('Email').fill(email);
			await visitor.getByRole('button', { name: 'Continue' }).click();
			await expect(visitor.getByRole('heading', { name: 'Check your email' })).toBeVisible();
			await visitor.getByLabel('Code').fill(await mailedCode(email));
			await visitor.getByRole('button', { name: 'Verify' }).click();
			await visitor.getByLabel('New password').fill(PASSWORD);
			await visitor.getByRole('button', { name: 'Continue' }).click();
			await expect(visitor.getByRole('heading', { name: 'Allow access' })).toBeVisible();
			// Nothing listens where the app would be: the person exists once they allow.
			await visitor
				.getByRole('button', { name: 'Allow' })
				.click({ noWaitAfter: true })
				.catch(() => undefined);
			await visitor.waitForTimeout(1_500);
		} catch (error) {
			ok = false;
			note = String(error).split('\n').slice(0, 3).join(' ').slice(0, 300);
			if (SHOTS)
				await visitor
					.screenshot({ path: `${SHOTS}/failed-sign-up-${email.split('.')[0]}.png` })
					.catch(() => undefined);
		}
		await context.close();
		const found = await api<{ data: { id: string }[] }>(
			`/v1/workspaces/${ws.id}/users?search=${encodeURIComponent(email)}`
		);
		const id = found.body?.data?.[0]?.id;
		if (id) made.userIds.push(id);
		else ok = false;
		const seen = await walk.since(from);
		walk.rows.push({
			area: 'Sign-in pages',
			what: `An end user signs up (${email.split('.')[0]})`,
			kind: 'action',
			path: `https://${host}/authorize`,
			result: ok ? 'OK' : 'broken',
			...seen,
			note: note || (id ? 'the user is listed by the API' : 'the user is not listed')
		});
	}
});

test('billing: a provider, a product, a paid subscription', async () => {
	const billing = `${made.project}/billing`;
	const host = `${ws.slug}.${AUTH_DOMAIN}`;
	const from = walk.mark();
	const steps: string[] = [];
	let ok = true;
	try {
		await until(
			'billing settings',
			120,
			() =>
				api(`/v1/projects/${made.projectId}/billing/settings`, {
					method: 'PATCH',
					body: { allow_test_in_production: true }
				}),
			(a) => a.status !== 409
		);
		const connection = await api<{ id: string }>(
			`/v1/projects/${made.projectId}/billing/connections/xendit/test`,
			{
				method: 'PUT',
				body: {
					methods: ['qris', 'virtual_account'],
					// The stand-in's fixed test credentials (../node/dev/int-xendit.mjs).
					credentials: {
						secret_key: 'xnd_development_int0001',
						callback_token: 'xendit-callback-token-int'
					}
				}
			}
		);
		made.connection = connection.body.id;
		steps.push(`connection ${connection.status}`);
		const product = await api(`/v1/projects/${made.projectId}/products`, {
			method: 'POST',
			body: {
				key: 'pro_monthly',
				name: 'Pro',
				kind: 'subscription',
				amount: 49_000,
				interval: 'month',
				entitlement: 'pro'
			}
		});
		steps.push(`product ${product.status}`);
		const key = await api<{ secret_key: string }>(
			`/v1/environments/${made.envId}/auth/secret-key/rotate`,
			{ method: 'POST' }
		);
		steps.push(`secret key ${key.status}`);
		const body = JSON.stringify({
			product: 'pro_monthly',
			user_id: made.userIds[0],
			success_url: 'http://127.0.0.1:9999/ok',
			cancel_url: 'http://127.0.0.1:9999/no'
		});
		const checkout = await edge(host, 'POST', '/v1/checkouts', {
			headers: {
				authorization: `Bearer ${key.body.secret_key}`,
				'content-type': 'application/json'
			},
			body
		});
		steps.push(`checkout ${checkout.status}`);
		const url = new URL((JSON.parse(checkout.body) as { checkout_url: string }).checkout_url);
		const method = await edge(url.host, 'POST', `${url.pathname}/method`, {
			headers: { 'content-type': 'application/x-www-form-urlencoded' },
			body: 'method=qris'
		});
		steps.push(`method ${method.status}`);
		const requests = (await (await fetch(`${XENDIT}/_int/requests`)).json()) as
			| { payment_request_id?: string; id?: string; status: string }[]
			| { data: { payment_request_id?: string; id?: string; status: string }[] };
		const list = Array.isArray(requests) ? requests : requests.data;
		const open = list.filter((one) => one.status !== 'SUCCEEDED').at(-1)!;
		const paid = (await (
			await fetch(`${XENDIT}/_int/pay/${open.payment_request_id ?? open.id}`, { method: 'POST' })
		).json()) as { headers: Record<string, string>; body: string };
		const hook = await edge(host, 'POST', `/webhooks/${made.connection}`, {
			headers: paid.headers,
			body: paid.body
		});
		steps.push(`webhook ${hook.status}`);
		await until(
			'payment paid',
			60,
			() => api<{ data: { status: string }[] }>(`/v1/projects/${made.projectId}/payments`),
			(p) => p.body.data?.some((one) => one.status === 'paid')
		);
		steps.push(`paid after ${timings['payment paid']} s`);
	} catch (error) {
		ok = false;
		steps.push(String(error).split('\n')[0].slice(0, 300));
	}
	const seen = await walk.since(from, [/billing\/settings 409 /]);
	walk.rows.push({
		area: 'Billing',
		what: 'Connect the Xendit stand-in, sell a subscription, the customer pays by QRIS',
		kind: 'action',
		path: '',
		result: ok && !seen.requests.length ? 'OK' : 'broken',
		...seen,
		note: steps.join('; ')
	});

	await screen('Billing', 'Overview', billing);
	await shot('billing-overview');
	await screen('Billing', 'Payments', `${billing}/payments`);
	await action('Billing', 'A paid payment is listed; open it', async () => {
		await expect(page.locator('tbody tr').first()).toContainText('Paid');
		await page
			.getByRole('link', { name: /^Open / })
			.first()
			.click();
		await expect(page.getByRole('dialog').or(details()).first()).toBeVisible();
		await page.waitForLoadState('networkidle');
		await shot('billing-payment');
		await page.keyboard.press('Escape');
	});
	await screen('Billing', 'Subscriptions', `${billing}/subscriptions`);
	await action('Billing', 'An active subscription is listed', async () => {
		await expect(page.locator('main').getByText('Active').first()).toBeVisible();
		await expect(page.locator('main').getByText(USERS[0]).first()).toBeVisible();
	});
	await shot('billing-subscriptions');
	await screen('Billing', 'Products', `${billing}/products`);
	await action('Billing', 'Add a product', async () => {
		await page.getByRole('button', { name: 'Add product' }).first().click();
		const dialog = page.getByRole('dialog', { name: 'Add product' });
		await dialog.getByLabel('Name').fill('Starter pack');
		await dialog.getByLabel('Price (IDR)').fill('25.000');
		await dialog.getByRole('button', { name: 'Add product' }).click();
		await expect(dialog).toHaveCount(0);
		await expect(page.getByText('Starter pack').first()).toBeVisible();
	});
	await screen('Billing', 'Webhooks', `${billing}/webhooks`);
	await screen('Billing', 'Provider', `${billing}/provider`);
	await action('Billing', 'The connected provider is shown', async () => {
		await expect(
			page
				.locator('main')
				.getByText(/Xendit/)
				.first()
		).toBeVisible();
	});
	await screen('Billing', 'Settings', `${billing}/settings`);
	await screen('Workspace', 'Billing', `/w/${ws.slug}/billing`);
	await shot('workspace-billing');
});

test('compute with something running', async () => {
	const compute = `${made.project}/env/production/compute`;
	await screen('Today', 'Today', made.project);
	await shot('today');
	await screen('Compute', 'Services', compute);
	await action('Compute', 'The service shows as running', async () => {
		await expect(page.locator('main').getByText('Running').first()).toBeVisible();
	});
	await shot('compute');
	await screen('Compute', 'Deployments', `${compute}/deployments`);
	await action('Compute', 'Open the deployment that succeeded', async () => {
		await page.locator('main [data-row]').first().click();
		await expect(details()).toBeVisible();
		await page.waitForLoadState('networkidle');
		await shot('compute-deployment');
		await page.keyboard.press('Escape');
	});
	await screen('Compute', 'Domains', `${compute}/domains`);
	await screen('Compute', 'Logs', `${compute}/logs`);
	await action('Compute', "The service's log lines arrive", async () => {
		// Lines come in chunks the agent uploads: up to a minute and a half after the start.
		await expect(async () => {
			await page.reload();
			await expect(
				page
					.locator('main')
					.getByText(/oxarium-static: serving/)
					.first()
			).toBeVisible({
				timeout: 4_000
			});
		}).toPass({ timeout: 120_000 });
	});
	await shot('compute-logs');
});

test('database that is ready', async () => {
	const database = `${made.project}/env/production/database`;
	await screen('Database', 'Overview', database);
	await shot('database');
	await screen('Database', 'Tables', `${database}/tables`);
	await action('Database', 'Open a table and read its rows', async () => {
		await page.getByRole('button', { name: /^items(\s|$)/ }).click();
		const grid = page.getByRole('grid', { name: 'public.items' });
		await expect(grid).toBeVisible();
		await expect(grid).toContainText('Item 1');
	});
	await shot('database-tables');
	await screen('Database', 'SQL', `${database}/sql`);
	await action('Database', 'Run a query', async () => {
		const editor = page.getByLabel('SQL statement');
		await editor.fill('SELECT name, price FROM items ORDER BY id LIMIT 5');
		await page.getByRole('button', { name: 'Run', exact: true }).click();
		await expect(page.getByTestId('sql-summary')).toContainText('5 rows');
		await expect(page.getByRole('grid', { name: 'Results' })).toContainText('Item 5');
	});
	await shot('database-sql');
	await action(
		'Database',
		'A mistake in the query is pointed at',
		async () => {
			const editor = page.getByLabel('SQL statement');
			await editor.fill('SELECT * FORM items');
			await editor.press('Control+Enter');
			await expect(page.getByTestId('sql-error')).toContainText('42601');
		},
		[/\/query 4\d\d /]
	);
	await screen('Database', 'Backups', `${database}/backups`);
	await action('Database', 'Back up now', async () => {
		await page.getByRole('button', { name: 'Back up now' }).click();
		await expect(page.getByText('Backup started.')).toBeVisible();
	});
	await shot('database-backups');
	await screen('Database', 'Settings', `${database}/settings`);
	await screen('Workspace', 'Workspace database', `/w/${ws.slug}/database`);
});

test('auth with end users', async () => {
	const auth = `${made.project}/auth`;
	await screen('Auth', 'Users', auth);
	await shot('auth-users');
	const email = USERS[1];
	await action('Auth', 'Find a user, ban and lift the ban', async () => {
		await page.getByRole('searchbox', { name: 'Search name or email' }).fill(email);
		const row = page.getByRole('row').filter({ hasText: email });
		await expect(row).toHaveCount(1);
		await row.getByRole('button', { name: `Actions: ${email}` }).click();
		await page.getByRole('menuitem', { name: 'Ban' }).click();
		const ban = page.getByRole('dialog', { name: `Ban ${email}?` });
		await ban.getByLabel('Reason').fill('Card testing');
		await ban.getByRole('button', { name: 'Ban' }).click();
		await expect(ban).toHaveCount(0);
		await expect(row).toContainText('Banned');
		await row.getByRole('button', { name: `Actions: ${email}` }).click();
		await page.getByRole('menuitem', { name: 'Lift ban' }).click();
		await expect(row).not.toContainText('Banned');
	});
	await action('Auth', 'Open a user', async () => {
		await page.getByRole('searchbox', { name: 'Search name or email' }).fill(USERS[0]);
		const row = page.getByRole('row').filter({ hasText: USERS[0] });
		await row.getByRole('link').first().click();
		await expect(page.locator('main').getByText(USERS[0]).first()).toBeVisible();
		await page.waitForLoadState('networkidle');
		await shot('auth-user');
	});
	await screen('Auth', 'Users (again)', auth);
	await action('Auth', 'Delete a user by typing the email', async () => {
		await page.getByRole('searchbox', { name: 'Search name or email' }).fill(email);
		const row = page.getByRole('row').filter({ hasText: email });
		await row.getByRole('button', { name: `Actions: ${email}` }).click();
		await page.getByRole('menuitem', { name: 'Delete user' }).click();
		const erase = page.getByRole('dialog', { name: `Delete ${email}?` });
		await erase.getByRole('textbox').fill(email);
		await erase.getByRole('button', { name: 'Delete user' }).click();
		await expect(erase).toHaveCount(0);
		await expect(page.getByText('No users match')).toBeVisible();
	});
	await screen('Auth', 'Sign-in', `${auth}/sign-in`);
	await action('Auth', 'The sign-in page is ready', async () => {
		await expect(page.getByTestId('sign-in-state').first()).toContainText('Ready');
	});
	await shot('auth-sign-in');
	await screen('Auth', 'Attributes', `${auth}/attributes`);
	await action('Auth', 'Add an attribute', async () => {
		// An empty list offers it twice: in the header and in the middle.
		await page.getByRole('button', { name: 'Add attribute' }).first().click();
		const dialog = page.getByRole('dialog', { name: 'Add attribute' });
		await dialog.getByLabel('Name').fill(`tier_${STAMP}`);
		await dialog.getByRole('button', { name: 'Add attribute' }).click();
		await expect(dialog).toHaveCount(0);
		await expect(page.getByText(`tier_${STAMP}`, { exact: true }).first()).toBeVisible();
	});
	await screen('Auth', 'Webhooks', `${auth}/webhooks`);
	await action('Auth', 'Add a webhook endpoint', async () => {
		await page.getByRole('button', { name: 'Add endpoint' }).first().click();
		const dialog = page.getByRole('dialog', { name: 'Add endpoint' });
		await dialog.getByLabel('URL').fill('https://api.example.com/hooks/oxarium');
		await dialog.getByRole('button', { name: 'Add endpoint' }).click();
		await expect(dialog).toHaveCount(0);
		await expect(page.getByText('https://api.example.com/hooks/oxarium').first()).toBeVisible();
	});
});

test('ledger', async () => {
	const ledgers = `/w/${ws.slug}/ledgers`;
	const name = `credits_${STAMP}`;
	await screen('Workspace', 'Ledgers', ledgers);
	if (!features.includes('ledger')) return;
	await action('Workspace', 'Create a ledger', async () => {
		await page.getByRole('button', { name: 'New ledger' }).first().click();
		const dialog = page.getByRole('dialog', { name: 'New ledger' });
		await dialog.getByLabel('Name').first().fill(name);
		await dialog.getByLabel('Unit').fill('credits');
		await dialog.getByLabel('Decimal places').fill('0');
		await dialog.getByRole('button', { name: 'New ledger' }).click();
		await expect(dialog).toHaveCount(0);
		await expect(page.getByRole('link', { name, exact: true })).toBeVisible();
	});
	const from = walk.mark();
	const credited = await page.evaluate(
		async ({ path, user }) => {
			const response = await fetch(path, {
				method: 'POST',
				credentials: 'include',
				headers: { 'content-type': 'application/json', 'idempotency-key': `walk-${Date.now()}` },
				body: JSON.stringify({ user_id: user, direction: 'credit', amount: 100, reason: 'Welcome' })
			});
			return response.status;
		},
		{ path: `/v1/workspaces/${ws.id}/ledgers/${name}/adjust`, user: made.userIds[0] }
	);
	const seen = await walk.since(from);
	walk.rows.push({
		area: 'Workspace',
		what: 'Credit a user 100 through the API',
		kind: 'action',
		path: '',
		result: credited < 300 ? 'OK' : 'broken',
		...seen,
		note: `answered ${credited}`
	});
	await action('Workspace', 'Open the ledger: the balance and its entry', async () => {
		await page.reload();
		await page.getByRole('link', { name, exact: true }).click();
		await expect(page.locator('main').getByText(USERS[0]).first()).toBeVisible();
		await expect(
			page
				.locator('main')
				.getByText(/100 credits/)
				.first()
		).toBeVisible();
		await page.waitForLoadState('networkidle');
	});
	await shot('ledger');
});

test('workspace, alerts and servers with live nodes', async () => {
	const workspace = `/w/${ws.slug}`;
	await screen('Workspace', 'Overview', workspace);
	await screen('Workspace', 'Plan & usage', `${workspace}/plan`);
	await shot('workspace-plan');
	await screen('Workspace', 'Audit log', `${workspace}/audit`);
	await screen('Alerts', 'Fired', `${workspace}/alerts`);
	await screen('Alerts', 'Rules', `${workspace}/alerts/rules`);
	await screen('Alerts', 'Channels', `${workspace}/alerts/channels`);
	await screen('Analytics', 'Analytics', `${made.project}/analytics`);
	for (const [what, path] of [
		['Overview', '/servers'],
		['Nodes', '/servers/nodes'],
		['System workloads', '/servers/workloads'],
		['Databases', '/servers/databases'],
		['Status', '/servers/status'],
		['Audit log', '/servers/audit']
	])
		await screen('Servers', what, path);
	await page.goto('/servers/nodes');
	await action('Servers', 'Open a node', async () => {
		await page.locator('main a[href*="/servers/nodes/"]').first().click();
		await expect(page.locator('main h1').first()).toBeVisible();
		await page.waitForLoadState('networkidle');
	});
	await shot('servers-node');
	await page.goto('/servers');
	await shot('servers');
});

test('report', () => {
	console.info(walk.summary());
	console.info('TIMINGS', JSON.stringify(timings));
});
