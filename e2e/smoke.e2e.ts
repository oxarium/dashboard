import { expect, test, type Page } from '@playwright/test';
import { DEMO_CLOUD } from './screens';
import { totp } from './totp';

const OWNER = { name: 'Rani Wijaya', email: 'rani@example.com', password: 'correct horse battery' };

/** Fails the test on any CSP / Trusted Types violation or uncaught error. */
function watchForViolations(page: Page): string[] {
	const problems: string[] = [];
	page.on('pageerror', (error) => problems.push(`pageerror: ${error.message}`));
	page.on('console', (message) => {
		const text = message.text();
		if (/Content Security Policy|TrustedHTML|TrustedScript|Trusted Type/i.test(text)) {
			problems.push(`console: ${text}`);
		}
	});
	return problems;
}

test.beforeEach(async ({ page }) => {
	await page.addInitScript(() => {
		localStorage.setItem('locale', 'en');
		sessionStorage.setItem('oxarium-mock-latency', '0');
		document.addEventListener('securitypolicyviolation', (event) => {
			console.error(`Content Security Policy violation: ${event.violatedDirective}`);
		});
	});
});

test('setup, sign in, project, variable, token change held for approval, approve', async ({
	page
}) => {
	const problems = watchForViolations(page);

	// Fresh mock database: the server needs its first owner.
	await page.goto('/?mock=reset');
	await expect(page).toHaveURL(/\/setup$/);
	await expect(page.getByRole('heading', { name: 'Initial setup' })).toBeVisible();

	await page.getByLabel('Setup token').fill('mock-setup-token');
	await page.getByLabel('Name', { exact: true }).fill(OWNER.name);
	await page.getByLabel('Email').fill(OWNER.email);
	await page.getByLabel('Password', { exact: true }).fill(OWNER.password);
	await page.getByLabel('Workspace name').fill('Acme');
	await page.getByRole('button', { name: 'Create owner account' }).click();

	// The owner must use two-step verification: setup flows straight into enrollment,
	// with the QR code already there, then continues to the workspace.
	await expect(page).toHaveURL(/\/account\/security\?next=%2Fw%2Facme$/);
	const secret = (await page.locator('main code').first().textContent())!.replace(/\s/g, '');
	await page.getByLabel('6-digit code').fill(totp(secret).code);
	await page.getByRole('button', { name: 'Confirm' }).click();
	await expect(page.getByRole('heading', { name: 'Recovery codes' })).toBeVisible();
	await page.getByRole('button', { name: 'Done' }).click();
	await expect(page).toHaveURL(/\/w\/acme$/);
	await expect(page.getByText('Turn on two-step verification to make changes.')).toHaveCount(0);

	// Sign out, then sign in again (password, then the authenticator code).
	await page.getByRole('button', { name: 'Account menu' }).click();
	await page.getByRole('menuitem', { name: 'Sign out' }).click();
	await expect(page).toHaveURL(/\/login/);
	await page.getByLabel('Email').fill(OWNER.email);
	await page.getByLabel('Password', { exact: true }).fill(OWNER.password);
	await page.getByRole('button', { name: 'Sign in' }).click();
	await page.getByLabel('Code from your authenticator app').fill(totp(secret).code);
	await expect(page).toHaveURL(/\/w\/acme$/);

	// Create a project; it starts with a production environment.
	await page
		.getByRole('navigation', { name: 'Workspace navigation' })
		.getByRole('link', { name: 'Projects' })
		.click();
	await page.getByRole('button', { name: 'Create project' }).first().click();
	const createProject = page.getByRole('dialog');
	await createProject.getByText('Your computer').click();
	await createProject.getByLabel('Name').fill('Billing API');
	await createProject.getByRole('button', { name: 'Create project' }).click();
	await expect(page).toHaveURL(/\/w\/acme\/p\/[^/]+$/);
	const projectUrl = new URL(page.url());
	const projectId = projectUrl.pathname.split('/').at(-1)!;
	// Nothing deployed yet: the first deploy is the page's guide.
	await expect(
		page.getByRole('heading', { name: 'Nothing is deployed to production yet.' })
	).toBeVisible();

	// Its second line needs a token: the link leads to one that may deploy, ready to be made.
	await page
		.getByTestId('first-deploy-login')
		.getByRole('link', { name: 'Create a token' })
		.click();
	const deployToken = page.getByRole('dialog');
	await expect(deployToken.getByLabel('Name')).toHaveValue('oxa');
	await expect(deployToken.getByRole('radio', { name: 'Deploy' })).toBeChecked();
	await expect(deployToken.getByRole('checkbox', { name: 'Deployments: Change' })).toBeChecked();
	await deployToken.getByRole('button', { name: 'Create token' }).click();
	await expect(deployToken.locator('output')).toContainText('oxt_');
	await expect(deployToken.getByTestId('token-login')).toContainText('oxa login --api-url http');
	await deployToken.getByRole('button', { name: 'Done' }).click();
	await expect(page.getByRole('row', { name: /^oxa oxt_/ })).toContainText('deployments:write');

	// Set a variable in production from the dashboard (applies immediately).
	await page.goto(`${projectUrl.pathname}/env/production`);
	await page.getByRole('button', { name: 'Add variable' }).first().click();
	const sheet = page.getByRole('dialog');
	await sheet.getByLabel('Key').fill('database url');
	await expect(sheet.getByLabel('Key')).toHaveValue('DATABASE_URL');
	await sheet.getByLabel('Value').fill('postgres://db.internal/billing');
	await sheet.getByRole('button', { name: 'Save' }).click();
	await expect(
		page.getByTestId('variables-list').getByText('DATABASE_URL', { exact: true })
	).toBeVisible();
	// Values are write-only: never rendered back.
	await expect(page.getByText('postgres://db.internal/billing')).toHaveCount(0);

	// Create an API token that may write variables.
	await page.goto('/w/acme/tokens');
	await page.getByRole('button', { name: 'Create token' }).first().click();
	const tokenSheet = page.getByRole('dialog');
	await tokenSheet.getByLabel('Name').fill('ci deploy');
	await tokenSheet.getByRole('checkbox', { name: 'Variables: Change' }).click();
	await tokenSheet.getByRole('button', { name: 'Create token' }).click();
	const token = (await tokenSheet.locator('output').textContent())!.trim();
	expect(token).toMatch(/^oxt_/);
	await tokenSheet.getByRole('button', { name: 'Done' }).click();
	await expect(page.getByRole('row', { name: /^ci deploy oxt_/ })).toBeVisible();
	// The secret is shown once and is gone after closing.
	await expect(page.getByText(token)).toHaveCount(0);

	// The token changes production: held for approval (202).
	const status = await page.evaluate(
		async ({ projectId, token }) => {
			const envs = (await (
				await fetch(`/v1/projects/${projectId}/environments`, { credentials: 'include' })
			).json()) as { data: { id: string; name: string }[] };
			const production = envs.data.find((env) => env.name === 'production')!;
			const response = await fetch(`/v1/environments/${production.id}/variables/API_KEY`, {
				method: 'PUT',
				headers: {
					authorization: `Bearer ${token}`,
					'content-type': 'application/json',
					'x-change-reason': 'Rotate the billing provider key.'
				},
				body: JSON.stringify({ value: 'k-123' })
			});
			return response.status;
		},
		{ projectId, token }
	);
	expect(status).toBe(202);

	// The approvals inbox shows it, with the agent's stated reason; approving applies it.
	await page.goto('/w/acme/approvals');
	await expect(page.getByText('API_KEY').first()).toBeVisible();
	await expect(page.getByText('Rotate the billing provider key.')).toBeVisible();
	await page.getByRole('button', { name: 'Approve' }).first().click();
	await expect(page.getByText('Change to API_KEY approved and applied.')).toBeVisible();

	await page.goto(`${projectUrl.pathname}/env/production`);
	await expect(
		page.getByTestId('variables-list').getByText('API_KEY', { exact: true })
	).toBeVisible();

	expect(problems).toEqual([]);
});

test('production headers are served', async ({ request }) => {
	const response = await request.get('/login');
	const headers = response.headers();
	expect(headers['content-security-policy']).toContain("frame-ancestors 'none'");
	expect(headers['content-security-policy']).toContain("script-src 'self'");
	expect(headers['content-security-policy']).not.toMatch(/script-src[^;]*unsafe-inline/);
	expect(headers['x-content-type-options']).toBe('nosniff');
	expect(headers['referrer-policy']).toBe('no-referrer');
	expect(headers['cross-origin-opener-policy']).toBe('same-origin');
});

test('unsafe next parameter is ignored after sign-in', async ({ page }) => {
	await page.goto('/?mock=demo');
	await expect(page).toHaveURL(/\/w\//);
	await page.goto('/login?next=https%3A%2F%2Fevil.example%2F');
	// A developer: no two-step requirement, so sign-in goes straight through.
	await page.getByLabel('Email').fill('sari@example.com');
	await page.getByLabel('Password', { exact: true }).fill('password1234');
	await page.getByRole('button', { name: 'Sign in' }).click();
	await expect(page).toHaveURL(/^http:\/\/127\.0\.0\.1:\d+\/w\//);
});

/** Opens the demo and visits every path; an error page, a console error or a violation fails. */
async function visit(
	page: Page,
	paths: (workspace: string, project: string) => string[],
	start = '/?mock=demo'
): Promise<{ problems: string[]; workspace: string }> {
	const problems = watchForViolations(page);
	page.on('console', (message) => {
		if (message.type() === 'error') problems.push(`console.error: ${message.text()}`);
	});
	await page.goto(start);
	await expect(page).toHaveURL(/\/w\/[^/]+$/);
	const workspace = new URL(page.url()).pathname;
	const project = await page
		.locator('main ul[aria-labelledby="overview-projects"] a')
		.first()
		.getAttribute('href');
	expect(project).toBeTruthy();
	for (const path of paths(workspace, project!)) {
		await page.goto(path);
		await expect(page.locator('main h1').first(), path).toBeVisible();
		await expect(page.getByText('Something went wrong'), path).toHaveCount(0);
	}
	return { problems, workspace };
}

test('workspace and account screens render without errors or policy violations', async ({
	page
}) => {
	test.setTimeout(60_000);
	const { problems, workspace } = await visit(page, (workspace) => [
		workspace,
		`${workspace}/projects`,
		`${workspace}/members`,
		`${workspace}/tokens`,
		`${workspace}/approvals`,
		`${workspace}/audit`,
		`${workspace}/settings`,
		`${workspace}/sign-in`,
		`${workspace}/billing`,
		`${workspace}/ledgers`,
		`${workspace}/ledgers/credits`,
		`${workspace}/database`,
		'/account',
		'/account/security',
		'/account/sessions'
	]);

	// Keyboard: the command palette opens with Ctrl+K and navigates.
	await page.goto(workspace);
	await expect(page.locator('main h1').first()).toBeVisible();
	await page.keyboard.press('Control+k');
	const palette = page.getByRole('dialog');
	await expect(palette).toBeVisible();
	await page.keyboard.type('audit');
	await page.keyboard.press('Enter');
	await expect(page).toHaveURL(/\/audit$/);

	expect(problems).toEqual([]);
});

test('project screens render without errors or policy violations', async ({ page }) => {
	test.setTimeout(60_000);
	const { problems } = await visit(page, (_, project) => [
		project,
		`${project}/env/production`,
		`${project}/env/production/variables`,
		`${project}/env/production/compute`,
		`${project}/env/production/compute/deployments`,
		`${project}/env/production/compute/domains`,
		`${project}/env/production/compute/logs`,
		`${project}/env/production/compute/terminal`,
		`${project}/env/production/compute/sandboxes`,
		`${project}/auth`,
		`${project}/auth/sign-up`,
		`${project}/auth/sign-in`,
		`${project}/auth/attributes`,
		`${project}/env/production/webhooks`,
		`${project}/billing`,
		`${project}/billing/payments`,
		`${project}/billing/subscriptions`,
		`${project}/billing/products`,
		`${project}/billing/webhooks`,
		`${project}/billing/provider`,
		`${project}/billing/settings`,
		`${project}/analytics`,
		`${project}/settings`,
		`${project}/env/production/database`,
		`${project}/env/production/database/tables`,
		`${project}/env/production/database/sql`,
		`${project}/env/production/database/backups`,
		`${project}/env/production/database/settings`,
		`${project}/env/preview/database`
	]);
	expect(problems).toEqual([]);
});

test('server screens render without errors or policy violations', async ({ page }) => {
	test.setTimeout(60_000);
	const { problems } = await visit(
		page,
		() => [
			'/servers',
			'/servers/nodes',
			'/servers/nodes?pool=compute&removed=1',
			'/servers/add',
			'/servers/workloads',
			'/servers/operators',
			'/servers/github',
			'/servers/audit',
			'/servers/databases'
		],
		// Adding a server is the hosted cloud's.
		DEMO_CLOUD
	);
	// Detail pages of the Servers area.
	for (const [list, pattern] of [
		['/servers/nodes', /\/servers\/nodes\/[^/]+$/],
		['/servers/workloads', /\/servers\/workloads\/[^/]+$/],
		['/servers/databases', /\/servers\/databases\/[^/]+$/]
	] as const) {
		await page.goto(list);
		await page.locator('main table tbody a').first().click();
		await expect(page).toHaveURL(pattern);
		await expect(page.locator('main h1').first()).toBeVisible();
	}
	expect(problems).toEqual([]);
});

test('a server without a pillar says so: one line, no numbers', async ({ page }) => {
	const problems: string[] = [];
	page.on('pageerror', (error) => problems.push(`pageerror: ${error.message}`));
	page.on('console', (message) => {
		if (message.type() === 'error' && !message.text().startsWith('Failed to load resource'))
			problems.push(`console.error: ${message.text()}`);
	});
	await page.addInitScript(() => {
		localStorage.setItem('locale', 'en');
		sessionStorage.setItem('oxarium-mock-latency', '0');
		// What a server of today answers in /v1/meta: none of the newer features.
		sessionStorage.setItem('oxarium-mock-pillars', '0');
		sessionStorage.setItem('oxarium-mock-databases', '0');
	});
	await page.goto('/?mock=demo');
	await expect(page).toHaveURL(/\/w\/acme$/);
	await page.goto('/w/acme/projects');
	await page.getByRole('link', { name: 'Storefront', exact: true }).first().click();
	await expect(page).toHaveURL(/\/p\/[^/]+$/);

	// The navigation is the same on every server; the page tells the truth.
	const nav = page.getByRole('navigation', { name: 'Project navigation' });
	for (const pillar of ['Compute', 'Database', 'Auth', 'Billing', 'Analytics']) {
		await nav.getByRole('link', { name: pillar, exact: true }).click();
		await expect(page.getByRole('heading', { name: pillar, level: 1 })).toBeVisible();
		await expect(page.getByText(`${pillar} isn't on this server yet`)).toBeVisible();
		await expect(page.getByText(/^Server \d/)).toBeVisible();
		// Nothing that looks like data.
		await expect(page.locator('main').getByRole('table')).toHaveCount(0);
		await expect(page.locator('main').getByRole('slider')).toHaveCount(0);
	}
	// Variables and settings work as before.
	await nav.getByRole('link', { name: 'Settings' }).click();
	const variables = page
		.getByRole('navigation', { name: 'Settings' })
		.getByRole('link', { name: 'Variables' });
	await variables.click();
	await expect(variables).toHaveAttribute('aria-current', 'page');

	expect(problems).toEqual([]);
});
