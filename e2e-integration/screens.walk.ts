import { expect, test, type Page } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { totp } from '../e2e/totp';

/**
 * Every screen of the dashboard against the real backend, one after the other: does it load
 * with no failed request and no console error, and do its main actions work? Nothing here
 * stops at the first fault: each screen and each action is one row of the report
 * (`WALK_REPORT`, JSON), so one run tells the whole story.
 *
 *   WALK=1 scripts/integration.sh
 */
const OWNER = { name: 'Rani Wijaya', email: 'rani@example.com', password: 'correct horse battery' };
const SETUP_TOKEN = process.env.SETUP_TOKEN ?? '';
const REPORT = process.env.WALK_REPORT ?? 'test-results/walk.json';
const SHOTS = process.env.WALK_SHOTS ?? '';

type Row = {
	area: string;
	what: string;
	kind: 'screen' | 'action';
	path: string;
	/** `no node`: it needs the data plane, which this stack does not run. */
	result: 'OK' | 'broken' | 'off' | 'no node';
	requests: string[];
	/** Refusals that are the API's way to say "not yet": no fault, but said in the report. */
	expected: string[];
	console: string[];
	note: string;
};
const rows: Row[] = [];
let features: string[] = [];

test.describe.configure({ mode: 'serial' });
test.setTimeout(600_000);

let page: Page;
/** API answers of 400 and above, and console errors, since the page was made. */
const failed: string[] = [];
const noise: string[] = [];
let workspace = '';
let workspaceId = '';
let project = '';

test.beforeAll(async ({ browser }) => {
	const context = await browser.newContext({ locale: 'en-US' });
	await context.addInitScript(() => localStorage.setItem('locale', 'en'));
	page = await context.newPage();
	page.setDefaultTimeout(8_000);
	page.on('pageerror', (error) => noise.push(`pageerror: ${error.message}`));
	page.on('console', (message) => {
		if (message.type() === 'error' && !message.text().startsWith('Failed to load resource'))
			noise.push(`console.error: ${message.text().slice(0, 300)}`);
	});
	page.on('response', (response) => {
		const url = new URL(response.url());
		if (!url.pathname.startsWith('/v1/') || response.status() < 400) return;
		const line = { text: `${response.request().method()} ${url.pathname} ${response.status()}` };
		failed.push(line.text);
		const at = failed.length - 1;
		void response
			.text()
			.catch(() => '')
			.then((body) => {
				const code = /"code":"([^"]+)"/.exec(body)?.[1];
				if (code) failed[at] = `${line.text} ${code}`;
			});
	});
});

test.afterAll(async () => {
	mkdirSync(REPORT.replace(/\/[^/]*$/, ''), { recursive: true });
	writeFileSync(REPORT, JSON.stringify({ features, rows }, null, '\t'));
	await page.context().close();
});

/** Requests that are refused by design on this page, so they are no fault. */
type Allow = RegExp[];
/**
 * No node runs here, so nothing of the data plane becomes ready, and the API says so with a
 * 409: the screens show it as a state ("Preparing", "Creating"), not as an error.
 */
const NOT_YET: Allow = [
	/ 409 (auth_not_ready|billing_not_ready|database_not_ready)$/,
	/ 503 database_unavailable$/
];
const mark = () => ({ failed: failed.length, noise: noise.length });
async function since(from: ReturnType<typeof mark>, allow: Allow = []) {
	// The codes of the last answers are read a moment after the answers themselves.
	await page.waitForTimeout(150);
	const all = [...new Set(failed.slice(from.failed))];
	const fine = (line: string) => [...NOT_YET, ...allow].some((ok) => ok.test(line));
	return {
		requests: all.filter((line) => !fine(line)),
		expected: all.filter(fine),
		console: noise.slice(from.noise)
	};
}

/** Opens a screen and writes its row. `off`: the server does not offer this part. */
async function screen(area: string, what: string, path: string, allow: Allow = []) {
	const from = mark();
	let note: string;
	let result: Row['result'] = 'OK';
	try {
		await page.goto(path);
		await expect(page.locator('main h1').first()).toBeVisible();
		await page.waitForLoadState('networkidle');
		const main = (await page.locator('main').innerText()).replace(/\s+/g, ' ').trim();
		if (/isn.t on this server yet/.test(main)) result = 'off';
		const alerts = await page.locator('main [role="alert"]').allTextContents();
		if (alerts.length) note = `says: ${alerts.join(' | ').replace(/\s+/g, ' ').slice(0, 200)}`;
		else note = main.slice(0, 140);
	} catch (error) {
		result = 'broken';
		note = String(error).split('\n')[0]!.slice(0, 200);
	}
	const seen = await since(from, allow);
	if (result === 'OK' && (seen.requests.length || seen.console.length)) result = 'broken';
	rows.push({ area, what, kind: 'screen', path, result, ...seen, note });
}

/** Does one thing on the screen that is open and writes its row. */
async function action(area: string, what: string, steps: () => Promise<void>, allow: Allow = []) {
	const from = mark();
	let note = '';
	let result: Row['result'] = 'OK';
	try {
		await steps();
	} catch (error) {
		result = 'broken';
		note = String(error).split('\n').slice(0, 3).join(' ').slice(0, 300);
		if (SHOTS) {
			mkdirSync(SHOTS, { recursive: true });
			const name = `${area} ${what}`.toLowerCase().replace(/[^a-z0-9]+/g, '-');
			await page.screenshot({ path: `${SHOTS}/failed-${name}.png` }).catch(() => undefined);
		}
		// Whatever was left open must not block the next screen.
		await page.keyboard.press('Escape').catch(() => undefined);
	}
	const seen = await since(from, allow);
	if (result === 'OK' && (seen.requests.length || seen.console.length)) result = 'broken';
	// Refused only with "not yet": the dashboard did its part, the data plane is not there.
	if (result === 'broken' && !seen.requests.length && !seen.console.length && seen.expected.length)
		result = 'no node';
	rows.push({
		area,
		what,
		kind: 'action',
		path: new URL(page.url()).pathname,
		result,
		...seen,
		note
	});
}

const has = (feature: string) => features.includes(feature);
const shot = async (name: string) => {
	if (!SHOTS) return;
	mkdirSync(SHOTS, { recursive: true });
	await page.waitForLoadState('networkidle');
	await page.screenshot({ path: `${SHOTS}/${name}.png` });
};
const api = <T>(path: string, init?: { method: string; body?: unknown; token?: string }) =>
	page.evaluate(
		async ({ path, init }) => {
			const response = await fetch(path, {
				method: init?.method ?? 'GET',
				credentials: init?.token ? 'omit' : 'include',
				headers: {
					...(init?.body === undefined ? {} : { 'content-type': 'application/json' }),
					...(init?.token
						? { authorization: `Bearer ${init.token}`, 'x-change-reason': 'walk: rotate the key' }
						: {})
				},
				...(init?.body === undefined ? {} : { body: JSON.stringify(init.body) })
			});
			return { status: response.status, body: (await response.json().catch(() => null)) as T };
		},
		{ path, init }
	);

test('setup: the owner, two-step verification, a project', async () => {
	expect(SETUP_TOKEN, 'SETUP_TOKEN env var').not.toBe('');
	await page.goto('/');
	await expect(page).toHaveURL(/\/setup$/);
	await page.getByLabel('Setup token').fill(SETUP_TOKEN);
	await page.getByLabel('Name', { exact: true }).fill(OWNER.name);
	await page.getByLabel('Email').fill(OWNER.email);
	await page.getByLabel('Password', { exact: true }).fill(OWNER.password);
	await page.getByLabel('Workspace name').fill('Acme');
	await Promise.all([
		page.waitForResponse((r) => r.url().endsWith('/v1/auth/setup'), { timeout: 30_000 }),
		page.getByRole('button', { name: 'Create owner account' }).click()
	]);
	await expect(page).toHaveURL(/\/account\/security/, { timeout: 30_000 });
	const secret = (await page.locator('main code').first().textContent())!.replace(/\s/g, '');
	await page.getByLabel('6-digit code').fill(totp(secret).code);
	await page.getByRole('button', { name: 'Confirm' }).click();
	await expect(page.getByRole('heading', { name: 'Recovery codes' })).toBeVisible();
	await page.getByRole('button', { name: 'Done' }).click();
	await expect(page).toHaveURL(/\/w\/acme$/);
	workspace = new URL(page.url()).pathname;
	features = (await api<{ features: string[] }>('/v1/meta')).body.features;
	workspaceId = (await api<{ data: { id: string }[] }>('/v1/workspaces')).body.data[0]!.id;
	console.info('FEATURES', features.join(' '));

	await screen('Workspace', 'Projects', `${workspace}/projects`);
	await action('Workspace', 'Create a project', async () => {
		await page.getByRole('button', { name: 'Create project' }).first().click();
		const dialog = page.getByRole('dialog');
		await dialog.getByLabel('Name').fill('Storefront');
		await dialog.getByRole('button', { name: 'Create project' }).click();
		await expect(page).toHaveURL(/\/w\/acme\/p\/[^/]+$/);
	});
	project = new URL(page.url()).pathname;
	expect(project).toMatch(/\/p\/[^/]+$/);
});

test('project: Today, Settings, Variables, Imports', async () => {
	await screen('Today', 'Today', project);
	await screen('Settings', 'General', `${project}/settings`);
	await action('Settings', 'Rename the project', async () => {
		await page.getByLabel('Name', { exact: true }).first().fill('Storefront ID');
		await page.getByRole('button', { name: 'Save' }).first().click();
		await expect(page.getByText('Storefront ID').first()).toBeVisible();
	});
	await action('Settings', 'Create an environment', async () => {
		await page.getByRole('button', { name: 'Create environment' }).click();
		const dialog = page.getByRole('dialog');
		await dialog.getByLabel('Name').fill('staging');
		await dialog.getByRole('button', { name: /^Create/ }).click();
		await expect(dialog).toHaveCount(0);
		await expect(page.getByText('staging', { exact: true }).first()).toBeVisible();
	});
	await action('Settings', 'Add a service', async () => {
		await page.getByRole('button', { name: 'Add service' }).click();
		const dialog = page.getByRole('dialog');
		await dialog.getByLabel('Name').fill('web');
		await dialog.getByRole('button', { name: /^(Add|Create|Save)/ }).click();
		await expect(dialog).toHaveCount(0);
	});

	await screen('Settings', 'Variables', `${project}/env/production/variables`);
	await action('Settings', 'Add a variable', async () => {
		await page.getByRole('button', { name: 'Add variable' }).first().click();
		const sheet = page.getByRole('dialog');
		await sheet.getByLabel('Key').fill('session secret');
		await sheet.getByLabel('Value').fill('s3cr3t-value-for-the-walk');
		await sheet.getByRole('button', { name: 'Save' }).click();
		await expect(page.getByRole('cell', { name: 'SESSION_SECRET', exact: true })).toBeVisible();
	});
	await screen('Settings', 'Imports', `${project}/imports`);
});

test('compute: services, deployments, domains, logs', async () => {
	const compute = `${project}/env/production/compute`;
	const projectId = project.split('/').at(-1)!;
	// Services come from a deploy (the CLI's way in): make two and deploy images.
	const envs = await api<{ data: { id: string; name: string }[] }>(
		`/v1/projects/${projectId}/environments`
	);
	const production = envs.body.data.find((env) => env.name === 'production')!;
	const from = mark();
	for (const body of [
		{ name: 'api', kind: 'web', config: { port: 8080 } },
		{ name: 'jobs', kind: 'worker' }
	])
		await api(`/v1/projects/${projectId}/services`, { method: 'POST', body });
	const deployed = await api<{ id?: string }>(`/v1/environments/${production.id}/deployments`, {
		method: 'POST',
		body: {
			source: {
				type: 'images',
				images: {
					api: 'registry.invalid/acme/api@sha256:' + 'a'.repeat(64),
					jobs: 'registry.invalid/acme/jobs@sha256:' + 'b'.repeat(64)
				}
			}
		}
	});
	const seeded = await since(from);
	rows.push({
		area: 'Compute',
		what: 'Seed two services and a deployment through the API',
		kind: 'action',
		path: '',
		result: deployed.status < 300 && !seeded.requests.length ? 'OK' : 'broken',
		...seeded,
		note: `deployment answered ${deployed.status}`
	});

	await screen('Compute', 'Services', compute);
	await shot('compute');
	await action('Compute', 'Open the deploy dialog', async () => {
		await page.getByRole('button', { name: 'Deploy' }).first().click();
		await expect(page.getByRole('dialog')).toBeVisible();
		await page.waitForLoadState('networkidle');
		await page.keyboard.press('Escape');
		await expect(page.getByRole('dialog')).toHaveCount(0);
	});
	await screen('Compute', 'Deployments', `${compute}/deployments`);
	await action('Compute', 'Open a deployment', async () => {
		await page.locator('main [data-row]').first().click();
		await expect(page.getByRole('complementary', { name: 'Details' })).toBeVisible();
		await page.waitForLoadState('networkidle');
		await page.keyboard.press('Escape');
	});
	await screen('Compute', 'Domains', `${compute}/domains`);
	if (has('domains'))
		await action('Compute', 'Add a domain', async () => {
			await page.getByRole('button', { name: 'Add domain' }).click();
			const dialog = page.getByRole('dialog');
			await dialog.getByLabel('Domain').fill('shop.example.com');
			await dialog.getByRole('button', { name: 'Add domain' }).click();
			await expect(page.getByText('shop.example.com').first()).toBeVisible();
			await expect(dialog).toHaveCount(0);
		});
	await screen('Compute', 'Logs', `${compute}/logs`);
});

test('database: overview, tables, SQL, backups, settings', async () => {
	const database = `${project}/env/production/database`;
	await screen('Database', 'Overview (none yet)', database);
	await action('Database', 'Create the database', async () => {
		await page.getByRole('button', { name: 'Create database' }).click();
		await expect(page.getByTestId('db-progress')).toBeVisible();
	});
	// No node runs in this stack: the database is asked for and waits for a server.
	await page.waitForTimeout(3_000);
	await screen('Database', 'Overview', database);
	await shot('database');
	for (const [what, tab] of [
		['Tables', 'tables'],
		['SQL', 'sql'],
		['Backups', 'backups'],
		['Settings', 'settings']
	])
		await screen('Database', what!, `${database}/${tab}`);
});

test('auth: workspace sign-in, users, sign-in, attributes, webhooks', async () => {
	await screen('Workspace', 'Sign-in', `${workspace}/sign-in`);
	if (has('auth')) {
		await action('Workspace', 'Turn on sign-in', async () => {
			await page.getByRole('button', { name: 'Turn on sign-in' }).click();
			await expect(page.getByText('Sign-in is on')).toBeVisible();
			await expect(page.getByRole('switch').first()).toBeVisible();
		});
		await page.waitForTimeout(2_000);
		await screen('Workspace', 'Sign-in (on)', `${workspace}/sign-in`);
	}
	await screen('Auth', 'Users', `${project}/auth`);
	await screen('Auth', 'Sign-in', `${project}/auth/sign-in`);
	if (has('auth')) {
		await action('Auth', 'Read the readiness of the sign-in pages', async () => {
			// No database server here: the pages wait, and the reason is one click away.
			const state = page.getByTestId('sign-in-state').first();
			await expect(state).toBeVisible();
			if ((await state.evaluate((node) => node.tagName)) === 'A') {
				await state.click();
				const details = page.getByRole('complementary', { name: 'Details' });
				await expect(details).toBeVisible();
				await expect(details.getByText(/database/i).first()).toBeVisible();
				await shot('auth-sign-in-state');
				await page.keyboard.press('Escape');
			}
		});
	}
	await screen('Auth', 'Attributes', `${project}/auth/attributes`);
	const signIn = await api<{ state?: string; state_reason?: string }>(
		`/v1/workspaces/${workspaceId}/auth`
	);
	if (has('auth') && signIn.body.state !== 'ready')
		for (const what of ['List, ban and delete users', 'Add an attribute'])
			rows.push({
				area: 'Auth',
				what,
				kind: 'action',
				path: '',
				result: 'no node',
				requests: [],
				expected: [],
				console: [],
				note: `sign-in pages are ${signIn.body.state} (${signIn.body.state_reason})`
			});
	else if (has('auth'))
		await action('Auth', 'Add an attribute', async () => {
			await page.getByRole('button', { name: 'Add attribute' }).click();
			const dialog = page.getByRole('dialog', { name: 'Add attribute' });
			await dialog.getByLabel('Name').fill('tier');
			await dialog.getByRole('button', { name: 'Add attribute' }).click();
			await expect(dialog).toHaveCount(0);
			await expect(page.getByText('tier', { exact: true }).first()).toBeVisible();
		});
	await screen('Auth', 'Webhooks', `${project}/auth/webhooks`);
	if (has('auth'))
		await action('Auth', 'Add a webhook endpoint', async () => {
			await page.getByRole('button', { name: 'Add endpoint' }).first().click();
			const dialog = page.getByRole('dialog', { name: 'Add endpoint' });
			await dialog.getByLabel('URL').fill('https://api.example.com/hooks/oxarium');
			await dialog.getByRole('button', { name: 'Add endpoint' }).click();
			await expect(dialog).toHaveCount(0);
			await expect(page.getByText('https://api.example.com/hooks/oxarium').first()).toBeVisible();
		});
});

test('billing: every tab, a product, settings', async () => {
	const billing = `${project}/billing`;
	await screen('Billing', 'Overview', billing);
	for (const [what, tab] of [
		['Payments', 'payments'],
		['Subscriptions', 'subscriptions'],
		['Products', 'products'],
		['Webhooks', 'webhooks'],
		['Provider', 'provider'],
		['Settings', 'settings']
	])
		await screen('Billing', what!, `${billing}/${tab}`);
	if (has('billing')) {
		await page.goto(`${billing}/products`);
		await action('Billing', 'Add a product', async () => {
			await page.getByRole('button', { name: 'Add product' }).first().click();
			const dialog = page.getByRole('dialog', { name: 'Add product' });
			await dialog.getByLabel('Name').fill('Team plan');
			await dialog.getByLabel('Price (IDR)').fill('249.000');
			await dialog.getByRole('button', { name: 'Add product' }).click();
			await expect(dialog).toHaveCount(0);
			await expect(page.getByText('Team plan').first()).toBeVisible();
		});
		await page.goto(`${billing}/settings`);
		await action('Billing', 'Save the settings', async () => {
			await page.waitForLoadState('networkidle');
			const save = page.getByRole('button', { name: 'Save' }).first();
			await expect(save).toBeVisible();
			await page
				.locator('main input[type="text"], main input:not([type])')
				.first()
				.fill('Acme Store');
			await save.click();
			await page.waitForLoadState('networkidle');
		});
	}
	await screen('Workspace', 'Billing', `${workspace}/billing`);
	await screen('Workspace', 'Ledgers', `${workspace}/ledgers`);
	if (has('ledger'))
		await action('Workspace', 'Create a ledger', async () => {
			await page.getByRole('button', { name: 'New ledger' }).first().click();
			const dialog = page.getByRole('dialog', { name: 'New ledger' });
			await dialog.getByLabel('Name').first().fill('credits');
			await dialog.getByLabel('Unit').fill('cr');
			await dialog.getByLabel('Decimal places').fill('0');
			await dialog.getByRole('button', { name: 'New ledger' }).click();
			await expect(dialog).toHaveCount(0);
			await expect(page.getByRole('link', { name: 'credits', exact: true })).toBeVisible();
		});
});

test('analytics', async () => {
	await screen('Analytics', 'Analytics', `${project}/analytics`);
	if (has('analytics'))
		await action('Analytics', 'Open the settings and save', async () => {
			await page.getByRole('button', { name: 'Settings' }).click();
			const settings = page.getByRole('dialog');
			await expect(settings).toBeVisible();
			await settings.getByRole('button', { name: 'Save' }).click();
			await expect(settings).toHaveCount(0);
		});
	await shot('analytics');
});

test('workspace: overview, database, members, tokens, approvals, audit, plan, settings', async () => {
	await screen('Workspace', 'Overview', workspace);
	await shot('workspace');
	await screen('Workspace', 'Workspace database', `${workspace}/database`, [
		// A workspace without a database is a 404 by contract.
		/\/workspaces\/[^/]+\/database 404 not_found$/
	]);
	await screen('Workspace', 'Members', `${workspace}/members`);
	await action('Workspace', 'Invite a member', async () => {
		await page.getByRole('button', { name: 'Invite member' }).first().click();
		const dialog = page.getByRole('dialog');
		await dialog.getByLabel('Email').fill('bima@example.com');
		await dialog.getByRole('button', { name: 'Create invitation' }).click();
		await expect(dialog.locator('output')).toContainText('/invite/');
		await dialog.getByRole('button', { name: 'Done' }).click();
	});

	await screen('Workspace', 'API tokens', `${workspace}/tokens`);
	let secret = '';
	await action('Workspace', 'Create a token', async () => {
		await page.getByRole('button', { name: 'Create token' }).first().click();
		const sheet = page.getByRole('dialog');
		await sheet.getByLabel('Name').fill('ci deploy');
		await sheet.getByText('variables:write').click();
		await sheet.getByRole('button', { name: 'Create token' }).click();
		secret = (await sheet.locator('output').textContent())!.trim();
		expect(secret).toMatch(/^oxt_/);
		await sheet.getByRole('button', { name: 'Done' }).click();
	});

	// An agent's change to production waits for a person: two of them, one for each answer.
	const projectId = project.split('/').at(-1)!;
	const envs = await api<{ data: { id: string; name: string }[] }>(
		`/v1/projects/${projectId}/environments`
	);
	const production = envs.body.data.find((env) => env.name === 'production')!;
	const held: number[] = [];
	for (const key of ['API_KEY', 'SENTRY_DSN'])
		held.push(
			(
				await api(`/v1/environments/${production.id}/variables/${key}`, {
					method: 'PUT',
					body: { value: 'value-from-the-agent' },
					token: secret
				})
			).status
		);
	await screen('Approvals', 'Pending', `${workspace}/approvals`);
	await shot('approvals');
	await action(
		'Approvals',
		`Approve a held change (agent answered ${held.join(', ')})`,
		async () => {
			await expect(page.getByText('API_KEY').first()).toBeVisible();
			await page
				.getByRole('listitem')
				.filter({ hasText: 'API_KEY' })
				.getByRole('button', { name: 'Approve' })
				.click();
			await expect(page.getByText(/API_KEY approved/)).toBeVisible();
		}
	);
	await action('Approvals', 'Reject a held change', async () => {
		await page
			.getByRole('listitem')
			.filter({ hasText: 'SENTRY_DSN' })
			.getByRole('button', { name: 'Reject' })
			.click();
		const dialog = page.getByRole('alertdialog').or(page.getByRole('dialog'));
		await dialog.getByRole('textbox').first().fill('Not now.');
		await dialog.getByRole('button', { name: 'Reject' }).click();
		await expect(page.getByText(/SENTRY_DSN rejected/)).toBeVisible();
	});
	await action('Approvals', 'History', async () => {
		await page.getByRole('tab', { name: 'History' }).click();
		await expect(page.getByText('Approved').first()).toBeVisible();
		await expect(page.getByText('Rejected').first()).toBeVisible();
	});

	await screen('Workspace', 'Audit log', `${workspace}/audit`);
	await screen('Workspace', 'Plan & usage', `${workspace}/plan`);
	await screen('Workspace', 'Settings', `${workspace}/settings`, [
		/\/workspaces\/[^/]+\/database 404 not_found$/
	]);
	await action('Workspace', 'Rename the workspace', async () => {
		await page.getByLabel('Name', { exact: true }).fill('Acme Indonesia');
		await page.getByRole('button', { name: 'Save' }).first().click();
		await expect(page.getByText('Acme Indonesia').first()).toBeVisible();
	});
});

test('alerts: fired, rules, channels', async () => {
	const alerts = `${workspace}/alerts`;
	await screen('Alerts', 'Fired', alerts);
	await screen('Alerts', 'Rules', `${alerts}/rules`);
	await shot('alerts-rules');
	await action('Alerts', 'Turn a rule off and on', async () => {
		const crash = page.getByRole('switch', { name: 'Crash loop' });
		await expect(crash).toBeChecked();
		await crash.click();
		await expect(crash).not.toBeChecked();
		await crash.click();
		await expect(crash).toBeChecked();
	});
	await action('Alerts', "Save the error spike's numbers", async () => {
		await page.getByLabel('Share of failed requests, in percent').fill('2.5');
		await page.getByLabel('Failed requests, at least').fill('50');
		await page.getByRole('button', { name: 'Save' }).click();
		await expect(page.getByText('Rule saved.')).toBeVisible();
		await page.reload();
		await expect(page.getByLabel('Share of failed requests, in percent')).toHaveValue('2.5');
	});
	await screen('Alerts', 'Channels', `${alerts}/channels`);
	await action('Alerts', 'Add an email channel', async () => {
		await page.getByRole('button', { name: 'Add channel' }).first().click();
		const dialog = page.getByRole('dialog', { name: 'Add channel' });
		await dialog.getByLabel('Name').fill('Team');
		await dialog.getByRole('button', { name: 'Add channel' }).click();
		await expect(dialog).toHaveCount(0);
		await expect(
			page.getByRole('complementary', { name: 'Details' }).getByRole('heading', { name: 'Team' })
		).toBeVisible();
	});
	await action('Alerts', 'Change what a channel wants, send a test', async () => {
		const details = page.getByRole('complementary', { name: 'Details' });
		const certificate = details.getByRole('checkbox', { name: 'Certificate expiring' });
		await certificate.click();
		await expect(certificate).not.toBeChecked();
		await details.getByRole('button', { name: 'Send test' }).click();
		await expect(
			page.getByText(/Test message sent|The test message was not delivered/)
		).toBeVisible();
	});
	await shot('alerts-channel');
	await action('Alerts', 'Remove the channel', async () => {
		const details = page.getByRole('complementary', { name: 'Details' });
		await details.getByRole('button', { name: 'Remove' }).click();
		await page.getByRole('alertdialog').getByRole('button', { name: 'Remove' }).click();
		await expect(page.getByText('Channel removed.')).toBeVisible();
	});
});

test('servers: every page, status and an incident', async () => {
	for (const [what, path] of [
		['Overview', '/servers'],
		['Nodes', '/servers/nodes'],
		['Add a server', '/servers/add'],
		['System workloads', '/servers/workloads'],
		['Databases', '/servers/databases'],
		['Operators', '/servers/operators'],
		['GitHub', '/servers/github'],
		['Audit log', '/servers/audit']
	])
		await screen('Servers', what!, path!);
	await screen('Servers', 'Status', '/servers/status');
	await shot('servers-status');
	await action('Servers', 'Open an incident', async () => {
		await page.getByRole('button', { name: 'Open incident' }).click();
		const dialog = page.getByRole('dialog', { name: 'Open incident' });
		await dialog.getByLabel('Title').fill('Slow builds');
		await dialog.getByRole('checkbox').first().click();
		await dialog.getByLabel('Message').fill('We are looking into slow builds.');
		await dialog.getByRole('button', { name: 'Open incident' }).click();
		await expect(dialog).toHaveCount(0);
		await expect(
			page
				.getByRole('complementary', { name: 'Details' })
				.getByRole('heading', { name: 'Slow builds' })
		).toBeVisible();
	});
	await action('Servers', 'Update and resolve the incident', async () => {
		const details = page.getByRole('complementary', { name: 'Details' });
		await details.locator('label').filter({ hasText: 'Monitoring' }).click();
		await details.getByLabel('Message').fill('A fix is out.');
		await details.getByRole('button', { name: 'Post update' }).click();
		await expect(details.getByRole('list', { name: 'Updates' }).getByRole('listitem')).toHaveCount(
			2
		);
		await details.locator('label').filter({ hasText: 'Resolved' }).click();
		await details.getByLabel('Message').fill('Builds are back to normal.');
		await details.getByRole('button', { name: 'Post update' }).click();
		await expect(page.getByText('Incident resolved.')).toBeVisible();
	});
});

test('account: profile, security, sessions', async () => {
	await screen('Account', 'Profile', '/account');
	await action('Account', 'Save the name', async () => {
		await page.getByLabel('Name', { exact: true }).fill('Rani W.');
		await page.getByRole('button', { name: 'Save' }).first().click();
		await page.waitForLoadState('networkidle');
		await expect(page.getByLabel('Name', { exact: true })).toHaveValue('Rani W.');
	});
	await screen('Account', 'Security', '/account/security');
	await screen('Account', 'Sessions', '/account/sessions');
});

test('report', async () => {
	const bad = rows.filter((row) => row.result === 'broken');
	console.info(
		'WALK\n' +
			rows
				.map(
					(row) =>
						`${row.result.padEnd(6)} ${row.kind.padEnd(6)} ${row.area} / ${row.what}` +
						(row.requests.length ? `\n         requests: ${row.requests.join('; ')}` : '') +
						(row.expected.length ? `\n         not yet: ${row.expected.join('; ')}` : '') +
						(row.console.length ? `\n         console: ${row.console.join('; ')}` : '') +
						(row.result !== 'OK' && row.note ? `\n         ${row.note}` : '')
				)
				.join('\n')
	);
	console.info(`WALK ${rows.length} rows, ${bad.length} broken`);
});
