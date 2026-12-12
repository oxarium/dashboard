import { execFileSync } from 'node:child_process';
import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { freshTotp, totp } from '../e2e/totp';

const OWNER = { name: 'Rani Wijaya', email: 'rani@example.com', password: 'correct horse battery' };
const DEV = {
	name: 'Bima Santoso',
	email: 'bima@example.com',
	password: 'another long passphrase'
};
const SETUP_TOKEN = process.env.SETUP_TOKEN ?? '';
/** `../node/dev/int-stack.sh` when the backend is the fleet integration stack (STACK=int). */
const INT_STACK = process.env.INT_STACK ?? '';

test.describe.configure({ mode: 'serial' });

function watch(page: Page): string[] {
	const problems: string[] = [];
	page.on('pageerror', (error) => problems.push(`pageerror: ${error.message}`));
	page.on('console', (message) => {
		// Expected 4xx responses are logged by the browser as resource errors; ignore only those.
		if (message.type() === 'error' && !message.text().startsWith('Failed to load resource'))
			problems.push(`console.error: ${message.text()}`);
	});
	return problems;
}

test.beforeEach(async ({ page }) => {
	await page.addInitScript(() => localStorage.setItem('locale', 'en'));
});

/** The owner's authenticator: secret and the last time step used (codes are single use). */
const owner = { secret: '', step: 0, recovery: [] as string[] };
/** Cookies of the owner's session from setup, so later tests need not sign in again. */
let ownerState: Awaited<ReturnType<BrowserContext['storageState']>> | undefined;

async function ownerPage(browser: Browser): Promise<{ page: Page; done: () => Promise<void> }> {
	const context = await browser.newContext({ locale: 'en-US', storageState: ownerState });
	await context.addInitScript(() => localStorage.setItem('locale', 'en'));
	const page = await context.newPage();
	return { page, done: () => context.close() };
}

/** Password, then (for the owner) a fresh authenticator code. */
async function signInWithCode(page: Page) {
	await signIn(page, OWNER);
	const next = await freshTotp(owner.secret, owner.step);
	owner.step = next.step;
	// Six digits submit on their own.
	await page.getByLabel('Code from your authenticator app').fill(next.code);
}

async function signIn(page: Page, who: { email: string; password: string }) {
	await page.goto('/login');
	await page.getByLabel('Email').fill(who.email);
	await page.getByLabel('Password', { exact: true }).fill(who.password);
	await page.getByRole('button', { name: 'Sign in' }).click();
	// Wait until the sign-in settled: either we left /login or the second step is shown.
	await expect(async () => {
		const left = !new URL(page.url()).pathname.startsWith('/login');
		const mfa = await page.getByText('Two-step verification').isVisible();
		expect(left || mfa).toBe(true);
	}).toPass({ timeout: 10_000 });
}

async function signOut(page: Page) {
	await page.getByRole('button', { name: 'Account menu' }).click();
	await page.getByRole('menuitem', { name: 'Sign out' }).click();
	await expect(page).toHaveURL(/\/login/);
}

let workspacePath = '';
let projectPath = '';
let inviteUrl = '';

test('first-run setup is guarded by the setup token', async ({ page }) => {
	expect(SETUP_TOKEN, 'SETUP_TOKEN env var').not.toBe('');
	const problems = watch(page);

	await page.goto('/');
	await expect(page).toHaveURL(/\/setup$/);

	await page.getByLabel('Setup token').fill('wrong-token');
	await page.getByLabel('Name', { exact: true }).fill(OWNER.name);
	await page.getByLabel('Email').fill(OWNER.email);
	await page.getByLabel('Password', { exact: true }).fill(OWNER.password);
	await page.getByLabel('Workspace name').fill('Acme');
	await page.getByRole('button', { name: 'Create owner account' }).click();
	await expect(page).toHaveURL(/\/setup$/);
	await expect(page.getByText("The setup token doesn't match.")).toBeVisible();

	// Wait for the request itself (password hashing can be slow under load), so a slow backend
	// is not mistaken for a click that sent nothing.
	await page.getByLabel('Setup token').fill(SETUP_TOKEN);
	const [created] = await Promise.all([
		page.waitForResponse(
			(r) => r.url().endsWith('/v1/auth/setup') && r.request().method() === 'POST',
			{ timeout: 30_000 }
		),
		page.getByRole('button', { name: 'Create owner account' }).click()
	]);
	expect(created.status()).toBe(201);

	// Owners must use two-step verification: setup continues straight into enrollment.
	await expect(page).toHaveURL(/\/account\/security\?next=%2Fw%2Facme$/);
	owner.secret = (await page.locator('main code').first().textContent())!.replace(/\s/g, '');
	expect(owner.secret.length).toBeGreaterThanOrEqual(16);
	const enrolled = totp(owner.secret);
	owner.step = enrolled.step;
	await page.getByLabel('6-digit code').fill(enrolled.code);
	await page.getByRole('button', { name: 'Confirm' }).click();
	await expect(page.getByRole('heading', { name: 'Recovery codes' })).toBeVisible();
	owner.recovery = (await page.locator('main ol li').allTextContents()).map((c) => c.trim());
	expect(owner.recovery).toHaveLength(10);
	await page.getByRole('button', { name: 'Done' }).click();
	await expect(page).toHaveURL(/\/w\/acme$/);
	workspacePath = new URL(page.url()).pathname;
	ownerState = await page.context().storageState();

	// The setup endpoint is closed for good.
	const again = await page.evaluate(async (token) => {
		const response = await fetch('/v1/auth/setup', {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify({
				setup_token: token,
				email: 'x@example.com',
				name: 'X',
				password: 'xxxxxxxxxxxx',
				workspace_name: 'X'
			})
		});
		return response.status;
	}, SETUP_TOKEN);
	expect(again).toBe(409);
	expect(problems).toEqual([]);
});

test('project, variable, agent token held for approval, approve', async ({ browser }) => {
	const { page, done } = await ownerPage(browser);
	const problems = watch(page);
	await page.goto(workspacePath);
	await expect(page.locator('main h1').first()).toBeVisible();

	await page
		.getByRole('navigation', { name: 'Workspace navigation' })
		.getByRole('link', { name: 'Projects' })
		.click();
	await page.getByRole('button', { name: 'Create project' }).first().click();
	const dialog = page.getByRole('dialog');
	await dialog.getByLabel('Name').fill('Billing API');
	await dialog.getByRole('button', { name: 'Create project' }).click();
	await expect(page).toHaveURL(/\/w\/acme\/p\/[^/]+$/);
	projectPath = new URL(page.url()).pathname;
	const projectId = projectPath.split('/').at(-1)!;
	await expect(page.getByRole('cell', { name: 'production', exact: true }).first()).toBeVisible();

	await page.goto(`${projectPath}/env/production`);
	await page.getByRole('button', { name: 'Add variable' }).first().click();
	const sheet = page.getByRole('dialog');
	await sheet.getByLabel('Key').fill('database url');
	await expect(sheet.getByLabel('Key')).toHaveValue('DATABASE_URL');
	await sheet.getByLabel('Value').fill('postgres://db.internal/billing');
	await sheet.getByRole('button', { name: 'Save' }).click();
	await expect(page.getByRole('cell', { name: 'DATABASE_URL', exact: true })).toBeVisible();
	await expect(page.getByText('postgres://db.internal/billing')).toHaveCount(0);

	await page.goto(`${workspacePath}/tokens`);
	await page.getByRole('button', { name: 'Create token' }).first().click();
	const tokenSheet = page.getByRole('dialog');
	await tokenSheet.getByLabel('Name').fill('ci deploy');
	await tokenSheet.getByText('variables:write').click();
	await tokenSheet.getByRole('button', { name: 'Create token' }).click();
	const secret = (await tokenSheet.locator('output').textContent())!.trim();
	expect(secret).toMatch(/^oxt_/);
	await tokenSheet.getByRole('button', { name: 'Done' }).click();
	await expect(page.getByText(secret)).toHaveCount(0);

	const result = await page.evaluate(
		async ({ projectId, secret }) => {
			const envs = (await (
				await fetch(`/v1/projects/${projectId}/environments`, { credentials: 'include' })
			).json()) as { data: { id: string; name: string }[] };
			const production = envs.data.find((env) => env.name === 'production')!;
			const put = await fetch(`/v1/environments/${production.id}/variables/API_KEY`, {
				method: 'PUT',
				credentials: 'omit',
				headers: {
					authorization: `Bearer ${secret}`,
					'content-type': 'application/json',
					'x-change-reason': 'rotate key for billing provider'
				},
				body: JSON.stringify({ value: 'k-123' })
			});
			const body = await put.text();
			return { status: put.status, leaksValue: body.includes('k-123') };
		},
		{ projectId, secret }
	);
	expect(result.status).toBe(202);
	expect(result.leaksValue).toBe(false);

	// The approvals inbox shows the agent's stated reason.
	await page.goto(`${workspacePath}/approvals`);
	await expect(page.getByText('API_KEY').first()).toBeVisible();
	await expect(page.getByText('rotate key for billing provider')).toBeVisible();
	await page.getByRole('button', { name: 'Approve' }).first().click();
	await expect(page.getByText('Change to API_KEY approved and applied.')).toBeVisible();

	await page.goto(`${projectPath}/env/production`);
	await expect(page.getByRole('cell', { name: 'API_KEY', exact: true })).toBeVisible();

	await page.goto(`${workspacePath}/audit`);
	await expect(page.getByText('ci deploy').first()).toBeVisible();
	expect(problems).toEqual([]);
	await done();
});

test('invitation: new developer joins and is limited by role', async ({ browser }) => {
	const { page, done } = await ownerPage(browser);
	const problems = watch(page);
	await page.goto(`${workspacePath}/members`);
	await page.getByRole('button', { name: 'Invite member' }).first().click();
	const dialog = page.getByRole('dialog');
	await dialog.getByLabel('Email').fill(DEV.email);
	await dialog.getByRole('button', { name: 'Create invitation' }).click();
	inviteUrl = (await dialog.locator('output').textContent())!.trim();
	expect(inviteUrl).toContain('/invite/');
	await dialog.getByRole('button', { name: 'Done' }).click();

	await joinAsDeveloper(browser);
	expect(problems).toEqual([]);
	await done();
});

async function joinAsDeveloper(browser: Browser) {
	const context = await browser.newContext({ locale: 'en-US' });
	const page = await context.newPage();
	await page.addInitScript(() => localStorage.setItem('locale', 'en'));
	const problems = watch(page);
	await page.goto(new URL(inviteUrl).pathname);
	await page.getByLabel('Name', { exact: true }).fill(DEV.name);
	await page.getByLabel('Password', { exact: true }).fill(DEV.password);
	await page.getByRole('button', { name: 'Create account and join' }).click();
	await expect(page).toHaveURL(/\/w\/acme/);

	// A developer cannot delete projects or read the audit log.
	const statuses = await page.evaluate(async (projectId) => {
		const del = await fetch(`/v1/projects/${projectId}`, {
			method: 'DELETE',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify({ confirm_name: 'Billing API' })
		});
		const me = (await (await fetch('/v1/me')).json()) as { workspaces: { id: string }[] };
		const audit = await fetch(`/v1/workspaces/${me.workspaces[0].id}/audit`);
		return [del.status, audit.status];
	}, projectPath.split('/').at(-1)!);
	expect(statuses).toEqual([403, 403]);
	expect(problems).toEqual([]);
	await context.close();
}

test('two-step verification: authenticator code, recovery code once', async ({ page }) => {
	test.setTimeout(150_000);
	const problems = watch(page);

	// Authenticator path, with a code from a later time step than any used so far.
	await signInWithCode(page);
	await expect(page).toHaveURL(new RegExp(`${workspacePath}$`));
	await signOut(page);

	// Recovery code path.
	await signIn(page, OWNER);
	await expect(page.getByText('Two-step verification')).toBeVisible();
	await page.getByRole('button', { name: 'Use a recovery code' }).click();
	await page.getByLabel('Recovery code').fill(owner.recovery[0]);
	await page.getByRole('button', { name: /verify|continue|sign in/i }).click();
	await expect(page).toHaveURL(new RegExp(`${workspacePath}$`));
	await signOut(page);

	// The same recovery code is single use.
	await signIn(page, OWNER);
	await page.getByRole('button', { name: 'Use a recovery code' }).click();
	await page.getByLabel('Recovery code').fill(owner.recovery[0]);
	await page.getByRole('button', { name: /verify|continue|sign in/i }).click();
	await expect(page).toHaveURL(/\/login/);
	expect(problems).toEqual([]);
});

test('servers: overview, join command, operators, instance audit', async ({ browser, request }) => {
	const meta = (await (await request.get('/v1/meta')).json()) as { features: string[] };
	test.skip(!meta.features.includes('fleet'), 'backend without the fleet feature');

	const { page, done } = await ownerPage(browser);
	const problems = watch(page);

	// The setup account is an operator: the Servers area is in the navigation.
	await page.goto(workspacePath);
	await page
		.getByRole('navigation', { name: 'Workspace navigation' })
		.getByRole('link', { name: 'Servers' })
		.click();
	await expect(page).toHaveURL(/\/servers$/);
	await expect(page.getByRole('heading', { name: 'Servers', level: 1 })).toBeVisible();

	// A join command is shown once, with the token and the CA pin.
	await page.goto('/servers/add?pool=compute');
	await page.getByRole('button', { name: 'Create join command' }).click();
	const command = page.locator('main pre');
	await expect(command).toContainText('oxarium-node join');
	await expect(command).toContainText('--token ');
	await expect(page.getByText('Waiting for the server…')).toBeVisible();

	// No server will use it here: revoke it.
	await page.goto('/servers/add');
	await page.getByRole('button', { name: 'Revoke compute' }).first().click();
	await expect(page.getByText('Join command revoked.')).toBeVisible();

	// The only operator cannot be revoked.
	await page.goto('/servers/operators');
	await expect(page.getByRole('row', { name: new RegExp(OWNER.name) })).toBeVisible();
	await expect(page.getByRole('button', { name: `Revoke ${OWNER.name}` })).toBeDisabled();
	await expect(page.getByText('There must be at least one operator.')).toBeVisible();

	// Instance-level actions are in the instance audit log.
	await page.goto('/servers/audit');
	await expect(page.getByText('Created join command').first()).toBeVisible();

	expect(problems).toEqual([]);
	await done();
});

test('databases on real nodes: create, SQL console, temporary login, backup, operator view', async ({
	browser,
	request
}) => {
	const meta = (await (await request.get('/v1/meta')).json()) as { features: string[] };
	test.skip(!meta.features.includes('databases'), 'backend without managed databases');
	test.skip(INT_STACK === '', 'no fleet to run databases on: use STACK=int scripts/integration.sh');
	test.setTimeout(900_000);

	// The stack's nodes (DB router, database servers) join with this operator's session.
	execFileSync(INT_STACK, ['join'], {
		env: {
			...process.env,
			INT_EMAIL: OWNER.email,
			INT_PASSWORD: OWNER.password,
			INT_TOTP_SECRET: owner.secret
		},
		stdio: 'inherit',
		timeout: 480_000
	});
	owner.step = totp(owner.secret).step; // the script may have used this step's code

	const { page, done } = await ownerPage(browser);
	const problems = watch(page);
	const header = page.locator('main header');
	const tabs = page.getByRole('navigation', { name: 'Database sections' });
	const projectId = projectPath.split('/').at(-1)!;

	// 1. One action creates the database; the page follows it until it is ready.
	await page.goto(`${projectPath}/env/production/database`);
	await expect(page.getByText('production has no database.')).toBeVisible();
	await page.getByRole('button', { name: 'Create database' }).click();
	await expect(page.getByTestId('db-progress')).toContainText('Creating the database');
	await expect(header.getByText('Ready')).toBeVisible({ timeout: 420_000 });
	await expect(page.getByTestId('db-progress')).toHaveCount(0);
	await expect(
		page.getByRole('listitem').filter({ hasText: 'DATABASE_URL' }).first()
	).toBeVisible();
	const listed = (await (await page.request.get(`/v1/projects/${projectId}/databases`)).json()) as {
		data: { ref: string }[];
	};
	const ref = listed.data[0].ref;
	expect(ref).toMatch(/^[a-z][a-z0-9]{13}$/);

	// 2. SQL console through the DB router: an error points at the spot, then results.
	await tabs.getByRole('link', { name: 'SQL' }).click();
	const editor = page.getByLabel('SQL statement');
	await editor.fill('SELECT * FORM pg_class');
	await editor.press('Control+Enter');
	const error = page.getByTestId('sql-error');
	await expect(error).toContainText('SQLSTATE 42601', { timeout: 30_000 });
	await expect(page.locator('main pre mark')).toHaveText('FORM');
	await editor.fill('SELECT 41 + 1 AS answer, current_user AS who');
	await page.getByRole('button', { name: 'Run', exact: true }).click();
	await expect(page.getByTestId('sql-summary')).toContainText('1 row', { timeout: 30_000 });
	const results = page.getByRole('grid', { name: 'Results' });
	await expect(results).toContainText('42');
	await expect(results).toContainText('readonly');
	// Read-only by default: a write is refused by Postgres itself.
	await editor.fill('CREATE TABLE refused (id int)');
	await editor.press('Control+Enter');
	await expect(page.getByTestId('sql-error')).toBeVisible({ timeout: 30_000 });

	// 3. A temporary login: the password is shown once.
	await tabs.getByRole('link', { name: 'Overview' }).click();
	await page.getByRole('button', { name: 'Create login' }).click();
	const dialog = page.getByRole('dialog', { name: 'Temporary login' });
	await dialog.getByRole('button', { name: 'Create login' }).click();
	const created = dialog.getByTestId('db-login-created');
	await expect(created).toContainText('postgres://s_');
	await expect(created).toContainText(`.${ref}:`);
	await dialog.getByRole('button', { name: 'Done' }).click();
	await expect(page.getByText(/postgres:\/\/s_/)).toHaveCount(0);

	// 4. Backups: the restore window and a backup on demand.
	await tabs.getByRole('link', { name: 'Backups' }).click();
	await expect(page.getByTestId('restore-window')).toBeVisible();
	await page.getByRole('button', { name: 'Back up now' }).click();
	await expect(page.getByText('Backup started.')).toBeVisible();

	// 5. The managed variables are locked.
	await page.goto(`${projectPath}/env/production`);
	const managed = page.getByRole('row', { name: /DATABASE_URL/ }).first();
	await expect(managed.getByTestId('variable-managed')).toBeVisible();
	await expect(page.getByRole('button', { name: 'Delete DATABASE_URL' })).toHaveCount(0);

	// 6. Operators see it with the server it runs on.
	await page.goto('/servers/databases');
	await page.getByRole('link', { name: ref }).click();
	await expect(page.locator('main h1')).toHaveText(ref);
	await expect(page.getByRole('link', { name: 'db', exact: true })).toBeVisible();

	expect(problems).toEqual([]);
	await done();
});
