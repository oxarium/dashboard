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
// The stack's certificate authority rig (`compose.issuer.yaml`): the resolver the backend asks,
// and the DNS the authority asks.
const DOH = process.env.INT_DOH ?? 'http://127.0.0.1:5594';
const CA_DNS = process.env.INT_CHALLTESTSRV ?? 'http://127.0.0.1:5595';
const COMPOSE = process.env.OXARIUM_INT_PROJECT ?? 'oxarium-int';
const NET_PREFIX = process.env.INT_NET_PREFIX ?? '172.30.158';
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
/** Answers of the real API that the mock must agree with, as they came. */
const answers: Record<string, unknown> = {};

test.beforeAll(async ({ browser }) => {
	const context = await browser.newContext({ locale: 'en-US', ignoreHTTPSErrors: true });
	await context.addInitScript(() => localStorage.setItem('locale', 'en'));
	page = await context.newPage();
	page.setDefaultTimeout(10_000);
	walk = startWalk(page, { shots: SHOTS });
});

const save = () =>
	walk.save(REPORT, {
		features,
		timings,
		made: { ...made, userIds: made.userIds.length },
		answers
	});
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

type Domain = {
	id: string;
	hostname: string;
	kind: string;
	status: string;
	status_message: string | null;
	dns_records: { type: string; name: string; value: string; purpose: string; found: boolean }[];
	certificate_expires_at: string | null;
	checked_at: string | null;
};

/** Says what DNS holds for a name, to the resolver the backend asks. */
const publish = (name: string, type: string, values: string[]) =>
	fetch(`${DOH}/_int/records/${encodeURIComponent(name)}/${type}`, {
		method: 'PUT',
		body: JSON.stringify(values)
	});

/** SQL on the stack's own control-plane database: only to make a count look old. */
const sql = (statement: string) =>
	execFileSync(
		'docker',
		['exec', `${COMPOSE}-postgres-1`, 'psql', '-U', 'oxarium', '-d', 'oxarium', '-c', statement],
		{ encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }
	);

test('a custom domain: its records, its certificate, and what the authority refuses', async () => {
	test.skip(!features.includes('domains'), 'the stack has no certificate authority');
	const names = {
		good: `shop-${STAMP}.walk.test`,
		wrong: `wrong-${STAMP}.walk.test`,
		refused: `refused-${STAMP}.walk.test`,
		caa: `caa-${STAMP}.walk.test`
	};
	const domainOf = async (hostname: string) =>
		(await api<{ data: Domain[] }>(`/v1/environments/${made.envId}/domains`)).body.data.find(
			(d) => d.hostname === hostname
		)!;
	const row = (hostname: string) =>
		page
			.getByRole('list', { name: 'Domains', exact: true })
			.locator('> li')
			.filter({ hasText: hostname });
	const add = async (hostname: string) => {
		await page.getByRole('button', { name: 'Add domain', exact: true }).click();
		const dialog = page.getByRole('dialog');
		await dialog.getByLabel('Domain').fill(hostname);
		await dialog.getByRole('button', { name: 'Add domain', exact: true }).click();
		await expect(dialog).toBeHidden();
		await expect(row(hostname)).toBeVisible();
	};
	const check = (hostname: string) =>
		row(hostname).getByRole('button', { name: 'Check now', exact: true }).click();
	/** Creates the records the API asks for: the TXT record, and the CNAME unless `only` the TXT. */
	const records = async (hostname: string, only?: 'ownership') => {
		for (const record of (await domainOf(hostname)).dns_records)
			if (record.type === 'TXT' || (record.type === 'CNAME' && !only))
				await publish(record.name, record.type, [record.value]);
	};
	/** Presses "Check now" until the row says `status`; how many presses it took. */
	const checkUntil = async (hostname: string, status: string) => {
		for (let presses = 1; presses <= 3; presses++) {
			await check(hostname);
			try {
				await expect(row(hostname)).toContainText(status, { timeout: 8_000 });
				return presses;
			} catch {
				// One more press: a check may take one step at a time.
			}
		}
		throw new Error(`${hostname} never said "${status}"`);
	};

	await screen(
		'Compute',
		'Domains (with a certificate authority)',
		`${made.project}/env/production/compute/domains`
	);
	answers.domains_default = (
		await api<{ data: Domain[] }>(`/v1/environments/${made.envId}/domains`)
	).body.data;
	await shot('domains-0-default');

	await action('Domains', 'Add a domain: it waits for its TXT record', async () => {
		await add(names.good);
		await expect(row(names.good)).toContainText('Waiting for the TXT record');
		await expect(row(names.good).getByRole('list')).toBeVisible();
		answers.domain_pending_verification = await domainOf(names.good);
		await shot('domains-1-pending-verification');
	});
	await action('Domains', 'The TXT record exists: it waits for DNS', async () => {
		await records(names.good, 'ownership');
		timings['presses to pending_dns'] = await checkUntil(names.good, 'Waiting for DNS');
		answers.domain_pending_dns = await domainOf(names.good);
		await shot('domains-2-pending-dns');
	});
	await action('Domains', 'A CNAME that points elsewhere: the row says what it sees', async () => {
		await add(names.wrong);
		await records(names.wrong, 'ownership');
		await publish(names.wrong, 'CNAME', ['elsewhere.example.net']);
		await check(names.wrong);
		await expect(row(names.wrong)).toContainText('Waiting for DNS');
		answers.domain_wrong_dns = await domainOf(names.wrong);
		answers.domain_wrong_dns_row = await row(names.wrong).innerText();
		await shot('domains-3-wrong-dns');
	});
	await action('Domains', 'The CNAME exists: the certificate is being issued', async () => {
		await records(names.good);
		timings['presses to issuing'] = await checkUntil(names.good, 'Issuing certificate');
		await expect(row(names.good).getByRole('list')).toHaveCount(0);
		answers.domain_issuing = await domainOf(names.good);
		await shot('domains-4-issuing');
	});
	// Meanwhile two the authority will not serve: one whose address nothing answers on, and one
	// whose CAA record names another authority.
	await action('Domains', 'Two more domains the authority will refuse', async () => {
		await fetch(`${CA_DNS}/add-a`, {
			method: 'POST',
			body: JSON.stringify({ host: `${names.refused}.`, addresses: [`${NET_PREFIX}.250`] })
		});
		await fetch(`${CA_DNS}/add-caa`, {
			method: 'POST',
			body: JSON.stringify({
				host: `${names.caa}.`,
				policies: [{ tag: 'issue', value: 'another-authority.example' }]
			})
		});
		for (const hostname of [names.refused, names.caa]) {
			await add(hostname);
			await records(hostname);
			timings[`presses to issuing (${hostname.split('-')[0]})`] = await checkUntil(
				hostname,
				'Issuing certificate'
			);
		}
	});
	await action('Domains', 'The certificate is issued: the row says until when', async () => {
		const started = Date.now();
		await expect(row(names.good)).toContainText('Active', { timeout: 600_000 });
		timings['certificate issued'] = Math.round((Date.now() - started) / 1000);
		await expect(row(names.good).getByTestId('certificate')).toHaveText(
			/^Certificate until \S.*\d{4}$/
		);
		answers.domain_active = await domainOf(names.good);
		await shot('domains-5-active');
	});
	await action('Domains', 'A refused certificate: why, and when to try again', async () => {
		const started = Date.now();
		await expect(row(names.refused)).toContainText('Failed', { timeout: 600_000 });
		timings['certificate refused'] = Math.round((Date.now() - started) / 1000);
		await expect(row(names.refused).locator('p')).toHaveText(
			/The certificate authority did not issue the certificate\.\s+You can try again at \d{2}[:.]\d{2}\./
		);
		await expect(
			row(names.refused).getByRole('button', { name: 'Try again', exact: true })
		).toHaveCount(0);
		const refused = await domainOf(names.refused);
		answers.domain_failed = refused;
		// Asking again within the hour: the API's own answer, for the mock to match.
		const again = await page.evaluate(async (id) => {
			const response = await fetch(`/v1/domains/${id}/verify`, {
				method: 'POST',
				credentials: 'include'
			});
			return {
				status: response.status,
				retry_after: response.headers.get('retry-after'),
				body: (await response.json().catch(() => null)) as unknown
			};
		}, refused.id);
		answers.domain_verify_again = again;
		await shot('domains-6-refused');
	});
	await action('Domains', 'A CAA record that names another authority', async () => {
		// The test authority may not read CAA records: the row then turns active, and the note says so.
		await expect(row(names.caa)).toContainText(/Failed|Active/, { timeout: 600_000 });
		answers.domain_caa = await domainOf(names.caa);
		answers.domain_caa_row = await row(names.caa).innerText();
		await shot('domains-7-caa');
	});
});

type SenderDns = {
	domain: string | null;
	spf: { name: string; status: string; records: string[] } | null;
	dmarc: { name: string; status: string; records: string[]; policy?: string | null } | null;
};

test('the sender domain: its SPF and DMARC records as DNS answers them', async () => {
	const block = page.getByTestId('sender-dns');
	const rows = block.locator('li[data-status]');
	/** The API's answer to the next look, as the page asked for it. */
	const answered = () =>
		page.waitForResponse((r) => r.url().includes('/auth/sender/dns'), { timeout: 20_000 });
	const again = async (key: string) => {
		const next = answered();
		await block.getByRole('button', { name: 'Check again', exact: true }).click();
		const response = await next;
		answers[key] = { status: response.status(), body: (await response.json()) as unknown };
	};

	const first = answered();
	await screen('Auth', 'Workspace sign-in', `/w/${ws.slug}/sign-in`);
	const seen = (await (await first).json()) as SenderDns;
	answers.sender_dns_first = seen;
	answers.sender = (await api<{ sender: unknown }>(`/v1/workspaces/${ws.id}/auth`)).body.sender;
	const domain = seen.domain;
	test.skip(!domain, 'the stack has no sender');

	await action('Sender DNS', 'Nothing in DNS: both records are missing', async () => {
		await expect(rows).toHaveCount(2);
		await expect(rows.nth(0)).toHaveAttribute('data-status', 'missing');
		await expect(rows.nth(1)).toHaveAttribute('data-status', 'missing');
		await block.scrollIntoViewIfNeeded();
		await shot('sender-dns-1-missing');
	});
	await action('Sender DNS', 'Both records exist: found, with their text', async () => {
		await publish(domain!, 'TXT', [
			'google-site-verification=walk',
			'v=spf1 include:_spf.mail.example ~all'
		]);
		await publish(`_dmarc.${domain}`, 'TXT', [
			`v=DMARC1; p=quarantine; rua=mailto:dmarc@${domain}`
		]);
		await again('sender_dns_found');
		await expect(rows.nth(0)).toHaveAttribute('data-status', 'ok');
		await expect(rows.nth(1)).toHaveAttribute('data-status', 'ok');
		await expect(rows.nth(0)).toContainText('v=spf1 include:_spf.mail.example ~all');
		await shot('sender-dns-2-found');
	});
	await action('Sender DNS', 'Two SPF records, one with markup: shown as text', async () => {
		await publish(domain!, 'TXT', [
			'v=spf1 -all',
			"v=spf1 <img src=x onerror=document.title='pwned'> ~all"
		]);
		await again('sender_dns_two');
		await expect(rows.nth(0)).toHaveAttribute('data-status', 'invalid');
		await expect(rows.nth(0)).toContainText('<img src=x');
		await expect(block.locator('img')).toHaveCount(0);
		expect(await page.title()).not.toContain('pwned');
		await shot('sender-dns-3-two-records');
	});
	await action(
		'Sender DNS',
		'A resolver that does not answer: could not be looked up',
		async () => {
			await fetch(`${DOH}/_int/fail/${encodeURIComponent(domain!)}`, { method: 'POST' });
			await again('sender_dns_unknown');
			await expect(rows.nth(0)).toHaveAttribute('data-status', 'unknown');
			await shot('sender-dns-4-unknown');
		}
	);
});

test('numbers as of: the counts of users and revenue, and their age once behind', async () => {
	type Analytics = {
		numbers_as_of?: { auth: string | null; billing: string | null };
		totals: Record<string, number | null>;
		previous: Record<string, number | null>;
		currency: string | null;
	};
	const analytics = `${made.project}/analytics`;
	const ask = () => api<Analytics>(`/v1/projects/${made.projectId}/analytics?range=30d`);
	// The job counts a workspace once an hour, a few at a pass: the first count is minutes away.
	await action('Numbers', 'The users of the project are counted', async () => {
		const counted = await until('first count of users', 300, ask, (a) =>
			Boolean(a.body?.numbers_as_of?.auth)
		);
		answers.analytics_counted = {
			numbers_as_of: counted.body.numbers_as_of,
			totals: counted.body.totals,
			previous: counted.body.previous,
			currency: counted.body.currency
		};
	});
	await screen('Analytics', 'Analytics (counts that keep up)', analytics);
	await action('Numbers', 'A count that keeps up says nothing about its age', async () => {
		await expect(page.locator('main dl').first()).toBeVisible();
		await expect(page.getByTestId('numbers-as-of')).toHaveCount(0);
		await shot('numbers-1-fresh');
	});
	await action('Numbers', 'Counts made hours ago say their age', async () => {
		// The stack cannot wait hours: the stored time of the counts is moved back instead.
		sql(
			`UPDATE auth_numbers SET counted_at = now() - interval '5 hours' WHERE project_id = '${made.projectId}';` +
				`UPDATE payer_numbers SET counted_at = now() - interval '3 days' WHERE environment_id = '${made.envId}';` +
				`UPDATE billing_workspaces SET metered_at = now() - interval '3 days' WHERE workspace_id = '${ws.id}'`
		);
		const behind = await ask();
		answers.analytics_behind = {
			numbers_as_of: behind.body.numbers_as_of,
			totals: behind.body.totals
		};
		await page.reload();
		await expect(page.locator('main dl').first()).toBeVisible();
		const ages = page.getByTestId('numbers-as-of');
		await expect(ages).toContainText(/Users as of 5 hours ago/);
		answers.analytics_behind_line = await ages.innerText();
		await shot('numbers-2-behind');
	});
});

test('the workspace summary: users, revenue and visitors, per project too', async () => {
	const answer = page.waitForResponse(
		(r) => /\/v1\/workspaces\/[^/]+\/summary/.test(r.url()) && r.status() === 200
	);
	await screen('Workspace', 'Overview (summary numbers)', `/w/${ws.slug}`);
	type Summary = {
		users: { total: number } | null;
		revenue: { currency: string; amount: number }[] | null;
		traffic: { visitors: number } | null;
		as_of?: string | null;
		by_project: { project_id: string; users: number | null; revenue: number | null }[];
	};
	const summary = (await (await answer).json()) as Summary;
	answers.workspace_summary = summary;
	answers.project_summary = (await api(`/v1/projects/${made.projectId}/summary`)).body;
	await action('Summary', 'The workspace line says the users the API counted', async () => {
		const users = page.locator('[data-fact="users"]');
		if ((summary.users?.total ?? 0) > 0) {
			await expect(users).toContainText(/users?$/);
			expect((await users.locator('span').innerText()).replace(/\D/g, '')).toBe(
				String(summary.users!.total)
			);
		} else await expect(users).toHaveCount(0);
		answers.overview_facts = await page.locator('main header, main').first().innerText();
		await shot('summary-1-overview');
	});
	await action(
		'Summary',
		'Revenue that is behind says its age, when revenue is shown',
		async () => {
			const shown = (summary.revenue ?? []).some((line) => line.amount > 0);
			const age = page.getByTestId('numbers-as-of');
			if (shown) await expect(age).toContainText(/Revenue as of 3 days ago/);
			else await expect(age).toHaveCount(0);
		}
	);
});

test('report', () => {
	console.info(walk.summary());
	console.info('TIMINGS', JSON.stringify(timings));
});
