import { expect, test, type Page } from '@playwright/test';

/** Fails the test on any CSP / Trusted Types violation, uncaught error or console error. */
function watch(page: Page): string[] {
	const problems: string[] = [];
	page.on('pageerror', (error) => problems.push(`pageerror: ${error.message}`));
	page.on('console', (message) => {
		const text = message.text();
		if (/Content Security Policy|TrustedHTML|TrustedScript|Trusted Type/i.test(text))
			problems.push(`console: ${text}`);
		else if (message.type() === 'error' && !text.startsWith('Failed to load resource'))
			problems.push(`console.error: ${text}`);
	});
	return problems;
}

/** The services of the demo's shop: its own code runs, and nothing was added to it yet. */
async function openServices(page: Page): Promise<string> {
	await page.goto('/w/acme/projects');
	await page.getByRole('link', { name: 'Storefront', exact: true }).first().click();
	await page.waitForURL(/\/p\/[^/]+$/);
	const services = `${new URL(page.url()).pathname}/env/production/compute/services`;
	await page.goto(services);
	return services;
}

const adding = (page: Page, name: string) => page.getByRole('dialog', { name: `Add ${name}` });
const added = (page: Page) => page.getByTestId('addons');

/** From the list of what can be added to the list of what is there. */
async function add(page: Page, name: string): Promise<void> {
	await page.getByTestId('apps').getByRole('button', { name, exact: true }).click();
	const dialog = adding(page, name);
	await dialog.getByRole('button', { name: 'Add', exact: true }).click();
	await expect(dialog).toHaveCount(0);
	await expect(added(page)).toBeVisible();
}

test.beforeEach(async ({ page }) => {
	await page.addInitScript(() => {
		localStorage.setItem('locale', 'en');
		sessionStorage.setItem('oxarium-mock-latency', '0');
	});
	await page.goto('/?mock=demo');
	await expect(page).toHaveURL(/\/w\/acme$/);
});

test('Redis for a project: added, used, renamed, removed and brought back', async ({ page }) => {
	test.slow();
	const problems = watch(page);
	const services = await openServices(page);
	const own = page.getByRole('list', { name: 'Services' }).locator('> li');
	await expect(own).toHaveCount(4);

	// Everything is filled in: one press adds it.
	await page.getByTestId('apps').getByRole('button', { name: 'Redis', exact: true }).click();
	const dialog = adding(page, 'Redis');
	await expect(dialog.getByLabel('Name')).toHaveValue('redis');
	await expect(dialog.getByRole('region', { name: 'Variables' })).toContainText('REDIS_URL');
	await dialog.getByRole('button', { name: 'Add', exact: true }).click();
	await expect(dialog).toHaveCount(0);
	const row = added(page).getByRole('listitem');
	await expect(row).toHaveCount(1);
	await expect(row).toContainText('REDIS_URL');
	await expect(row).toContainText('Running', { timeout: 20_000 });
	// The project's own services go on as they were, and get the variable when they restart.
	await expect(own).toHaveCount(4);
	await expect(page.getByTestId('stale-services')).toBeVisible();

	await row.getByRole('link', { name: 'redis' }).click();
	await expect(page).toHaveURL(new RegExp(`${services}/redis$`));
	await expect(page.getByRole('heading', { level: 1, name: 'redis' })).toBeVisible();
	const variables = page.getByTestId('addon-variables');
	const value = variables.getByTestId('addon-value');
	await expect(value).toContainText('••••••••@redis:6379');
	await variables.getByRole('button', { name: 'Show password: REDIS_URL' }).click();
	await expect(value).toHaveText(/^\s*redis:\/\/default:\w{12,}@redis:6379/);
	await variables.getByRole('button', { name: 'Hide password: REDIS_URL' }).click();
	await expect(value).toContainText('••••••••@redis:6379');

	await page.getByRole('button', { name: 'Rename' }).click();
	const rename = page.getByRole('dialog', { name: 'Rename the variables' });
	await rename.getByLabel('REDIS_URL').fill('CACHE_URL');
	await rename.getByRole('button', { name: 'Save' }).click();
	await expect(rename).toHaveCount(0);
	await expect(variables).toContainText('CACHE_URL');

	// Among the project's variables it stands apart, and leads back.
	await page.goto(services.replace('compute/services', 'variables'));
	const given = page.getByTestId('variables-addons');
	await expect(given.getByRole('listitem')).toHaveCount(1);
	await expect(given).toContainText('CACHE_URL');
	await given.getByRole('link', { name: 'redis' }).click();
	await expect(page.getByRole('heading', { level: 1, name: 'redis' })).toBeVisible();

	await page.getByRole('button', { name: 'Remove' }).click();
	const sure = page.getByRole('dialog', { name: 'Remove redis?' });
	await sure.getByLabel(/^Type /).fill('redis');
	await sure.getByRole('button', { name: 'Remove' }).click();
	await expect(page).toHaveURL(new RegExp(`${services}$`));
	const removed = page.getByTestId('addon-removed');
	await expect(removed).toContainText('Its data is deleted on');
	await removed.getByRole('button', { name: 'Recover: redis' }).click();
	await expect(removed).toHaveCount(0);
	await expect(added(page).getByRole('link', { name: 'redis' })).toBeVisible();
	await expect(row).toContainText('CACHE_URL');
	expect(problems).toEqual([]);
});

test('a second one finds names that are free, and says which are not', async ({ page }) => {
	const problems = watch(page);
	await openServices(page);
	await add(page, 'Redis');
	await page.getByRole('button', { name: 'Add', exact: true }).click();
	await page
		.getByRole('dialog', { name: 'Add to this project' })
		.getByRole('button', { name: 'Valkey' })
		.click();
	const dialog = adding(page, 'Valkey');
	await expect(dialog.getByLabel('Name')).toHaveValue('valkey');
	await expect(dialog.getByRole('region', { name: 'Variables' })).toContainText('VALKEY_REDIS_URL');
	await dialog.getByRole('button', { name: 'Rename' }).click();
	const key = dialog.getByLabel('REDIS_URL');
	await expect(key).toBeFocused();
	await expect(key).toHaveValue('VALKEY_REDIS_URL');

	// Said on the field before anything is sent.
	await dialog.getByLabel('Name').fill('redis');
	await expect(dialog.getByText('Already in use.')).toHaveCount(1);
	await dialog.getByLabel('Name').fill('cache');
	await expect(dialog.getByText('Already in use.')).toHaveCount(0);
	await key.fill('REDIS_URL');
	await expect(dialog.getByText('Already in use.')).toHaveCount(1);
	await key.fill('CACHE_URL');
	await expect(dialog.getByText('Already in use.')).toHaveCount(0);
	await dialog.getByRole('button', { name: 'Add', exact: true }).click();
	await expect(dialog).toHaveCount(0);
	const rows = added(page).getByRole('listitem');
	await expect(rows).toHaveCount(2);
	await expect(rows.filter({ hasText: 'CACHE_URL' })).toContainText('cache');
	expect(problems).toEqual([]);
});

test('a database is not made where an add-on has its name', async ({ page }) => {
	const problems = watch(page);
	await page.goto('/w/acme/projects');
	await page.getByRole('button', { name: 'Create project' }).click();
	const fresh = page.getByRole('dialog', { name: 'Create project' });
	await fresh.getByText('Your computer').click();
	await fresh.getByLabel('Name').fill('Ledger');
	await fresh.getByRole('button', { name: 'Create project' }).click();
	await page.waitForURL(/\/p\/[^/]+$/);
	const project = `${new URL(page.url()).pathname}/env/production`;
	await page.goto(`${project}/compute/services`);
	await page.getByTestId('apps').getByRole('button', { name: 'MySQL', exact: true }).click();
	const dialog = adding(page, 'MySQL');
	await dialog.getByRole('button', { name: 'Rename' }).click();
	await dialog.getByLabel('MYSQL_URL').fill('DATABASE_URL');
	await dialog.getByRole('button', { name: 'Add', exact: true }).click();
	await expect(dialog).toHaveCount(0);

	// The code works with that add-on by this name: nothing is written over, and the way out is one press.
	await page.goto(`${project}/database`);
	await page.getByRole('button', { name: 'Create database' }).click();
	await expect(page.getByText('DATABASE_URL leads to an add-on here.')).toBeVisible();
	await page.getByRole('button', { name: 'Variables', exact: true }).click();
	await expect(page).toHaveURL(/\/variables$/);
	await expect(page.getByRole('main')).toContainText('DATABASE_URL');
	expect(problems).toEqual([]);
});

test('the store leads into a project', async ({ page }) => {
	const problems = watch(page);
	await page.goto('/w/acme/apps/redis');
	await expect(page.getByRole('heading', { level: 1, name: 'Redis' })).toBeVisible();
	await expect(page.getByTestId('app-gives')).toHaveText('REDIS_URL');
	// It has no page of its own, so there is nothing to install by itself.
	await expect(page.getByRole('button', { name: 'Install' })).toHaveCount(0);
	await page.getByRole('button', { name: 'Add to a project' }).click();
	await page.getByRole('menuitem', { name: 'Storefront', exact: true }).click();
	const dialog = adding(page, 'Redis');
	await expect(dialog.getByLabel('Name')).toHaveValue('redis');
	await expect(page).toHaveURL(/\/env\/production\/compute\/services$/);
	await dialog.getByRole('button', { name: 'Add', exact: true }).click();
	await expect(added(page).getByRole('link', { name: 'redis' })).toBeVisible();
	expect(problems).toEqual([]);
});

test('its disk is backed up and restored like an app', async ({ page }) => {
	test.slow();
	const problems = watch(page);
	const services = await openServices(page);
	await add(page, 'MySQL');
	await added(page).getByRole('link', { name: 'mysql' }).click();
	await expect(page.getByTestId('addon-facts')).toContainText('Backups', { timeout: 20_000 });
	await page.getByTestId('app-backed-up').getByRole('link').click();
	await expect(page).toHaveURL(new RegExp(`${services}/mysql/backups$`));
	await page.getByRole('button', { name: 'Back up now' }).click();
	const restore = page.getByTestId('app-backup').getByRole('button', { name: /^Restore to/ });
	await expect(restore).toBeVisible({ timeout: 15_000 });
	await restore.click();
	const dialog = page.getByRole('dialog', { name: 'Restore mysql?' });
	await dialog.getByRole('button', { name: 'Restore' }).click();
	await expect(dialog).toHaveCount(0);
	await expect(page.getByTestId('app-restored')).toContainText('Restored', { timeout: 20_000 });
	expect(problems).toEqual([]);
});

test('an address that no add-on has says so and leads back', async ({ page }) => {
	const services = await openServices(page);
	await page.goto(`${services}/unknown`);
	await expect(page.getByText('Not found.')).toBeVisible();
	await expect(page.getByTestId('addon-variables')).toHaveCount(0);
	await page.getByRole('main').getByRole('link', { name: 'Services' }).first().click();
	await expect(page).toHaveURL(new RegExp(`${services}$`));
});
