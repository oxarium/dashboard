import { expect, test, type Page } from '@playwright/test';
import { DEMO_CLOUD } from './screens';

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

test.beforeEach(async ({ page }) => {
	await page.addInitScript(() => {
		localStorage.setItem('locale', 'en');
		sessionStorage.setItem('oxarium-mock-latency', '0');
		document.addEventListener('securitypolicyviolation', (event) => {
			console.error(`Content Security Policy violation: ${event.violatedDirective}`);
		});
	});
});

const PROD_REF = 'k3x9p2m7q4r8tz';
const CHECKOUT_REF = 'c8v3n6b2x5z1ka';

/** Signs in to the demo (Rani: owner and operator) and returns the path of a project. */
async function project(page: Page, name: string): Promise<string> {
	await page.goto('/?mock=demo');
	await expect(page).toHaveURL(/\/w\/acme$/);
	await page.goto('/w/acme/projects');
	await page.getByRole('link', { name, exact: true }).first().click();
	await expect(page).toHaveURL(/\/p\/[^/]+$/);
	return new URL(page.url()).pathname;
}
const storefront = (page: Page) => project(page, 'Storefront');

// The page's own header: a card on the page has a header too.
const header = (page: Page) => page.locator('main header').first();
const tabs = (page: Page) => page.getByRole('navigation', { name: 'Database sections' });

test('database: create, tables, SQL error then results, one-time login, managed variable', async ({
	page
}) => {
	test.setTimeout(90_000);
	const problems = watch(page);
	const project = await storefront(page);

	// 1. No database yet: one action creates it; it is ready on its own.
	await page.goto(`${project}/env/feat-onboarding/database`);
	await expect(page.getByText('feat-onboarding has no database.')).toBeVisible();
	await page.getByRole('button', { name: 'Create database' }).click();
	await expect(page.getByTestId('db-progress')).toContainText('Creating the database');
	// Ready: the progress goes and the header says so in a word.
	await expect(page.getByTestId('db-progress')).toHaveCount(0, { timeout: 15_000 });
	await expect(header(page).getByText('Creating')).toHaveCount(0);
	await expect(header(page).getByText('Ready')).toBeVisible();
	await expect(
		page.getByRole('listitem').filter({ hasText: 'DATABASE_URL' }).first()
	).toBeVisible();

	// Nothing of its own yet: the page offers the first table and opens none of the platform's.
	await tabs(page).getByRole('link', { name: 'Tables' }).click();
	const schemas = page.getByRole('navigation', { name: 'Schemas' });
	await expect(schemas.getByRole('button', { name: /^migrations(\s|$)/ })).toBeVisible();
	// (A phone's list of tables says it too, hidden here.)
	await expect(page.locator('p', { hasText: 'No tables yet.' })).toBeVisible();
	await expect(page.getByRole('grid')).toHaveCount(0);
	await page.getByText('New table', { exact: true }).click();
	await expect(page.getByRole('dialog', { name: 'New table' })).toBeVisible();
	await page.keyboard.press('Escape');

	// 2. Tables: pick one, read rows a page at a time; wide tables open values in the inspector.
	await page.goto(`${project}/env/production/database/tables`);
	// People's own schemas stand before the platform's.
	await expect(schemas.locator('p').first()).toHaveText('public');
	await page.getByRole('button', { name: /^orders(\s|$)/ }).click();
	const orders = page.getByRole('grid', { name: 'public.orders' });
	await expect(orders).toBeVisible();
	await expect(page.getByText('Rows 1–100')).toBeVisible();
	await page.getByRole('button', { name: 'Next' }).click();
	await expect(page.getByText('Rows 101–200')).toBeVisible();
	await page.getByRole('button', { name: /^Daily Report(\s|$)/ }).click();
	const report = page.getByRole('grid', { name: 'public.Daily Report' });
	await expect(report).toBeVisible();
	await report.focus();
	await page.keyboard.press('End');
	await page.keyboard.press('Enter');
	const row = page.getByRole('complementary', { name: 'Details' });
	await expect(row.getByRole('heading', { name: 'Row 1' })).toBeVisible();
	await expect(page).toHaveURL(/[?&]row=1\b/);
	await page.keyboard.press('Escape');
	await expect(row).toHaveCount(0);

	// 3. SQL: an error points at the spot; fixing it shows results.
	await tabs(page).getByRole('link', { name: 'SQL' }).click();
	const editor = page.getByLabel('SQL statement');
	await editor.fill('SELECT * FORM orders');
	await editor.press('Control+Enter');
	const error = page.getByTestId('sql-error');
	await expect(error).toContainText('SQLSTATE 42601');
	await expect(error).toContainText('Line 1, column 10');
	await expect(page.locator('main pre mark')).toHaveText('FORM');
	await expect(editor).toHaveAttribute('aria-invalid', 'true');
	await editor.fill('SELECT * FROM orders LIMIT 5');
	await expect(page.locator('main pre mark')).toHaveCount(0);
	await page.getByRole('button', { name: 'Run', exact: true }).click();
	await expect(page.getByTestId('sql-summary')).toContainText('5 rows');
	await expect(page.getByRole('grid', { name: 'Results' })).toBeVisible();
	// Large results stop at the row limit and say so.
	await editor.fill('SELECT * FROM events');
	await editor.press('Control+Enter');
	await expect(page.getByText(/Only the first 1,000 rows are shown/)).toBeVisible();
	// Read-only by default: writes are refused until write mode is on.
	await editor.fill("UPDATE orders SET status = 'x' WHERE id = 1");
	await editor.press('Control+Enter');
	await expect(page.getByTestId('sql-error')).toContainText('Turn on write mode');
	// On production, write mode asks first and names the environment.
	await page.getByRole('switch', { name: 'Write mode' }).click();
	const confirm = page.getByRole('alertdialog', { name: 'Turn on write mode for production?' });
	await expect(confirm).toBeVisible();
	await confirm.getByRole('button', { name: 'Cancel' }).click();
	await expect(page.getByRole('switch', { name: 'Write mode' })).toHaveAttribute(
		'aria-checked',
		'false'
	);

	// 4. Temporary login: the password is shown once. The overview is the section's first tab.
	await page.locator('main .bar nav').getByRole('link', { name: 'Overview', exact: true }).click();
	await expect(page.getByTestId('db-logins').locator('li')).toHaveCount(1);
	await page.getByRole('button', { name: 'Create login' }).click();
	const dialog = page.getByRole('dialog', { name: 'Temporary login' });
	await dialog.getByRole('button', { name: 'Create login' }).click();
	const created = dialog.getByTestId('db-login-created');
	await expect(created).toContainText('postgres://s_');
	await expect(created).toContainText('@127.0.0.1:54329/main?sslmode=disable');
	await expect(created).toContainText('oxa db tunnel --env production --port 54329');
	await dialog.getByRole('button', { name: 'Done' }).click();
	await expect(page.getByText(/postgres:\/\/s_/)).toHaveCount(0);
	// The dialog is gone before the page is used again (its submit button has the same name).
	await expect(dialog).toBeHidden();
	await page.getByRole('button', { name: 'Create login' }).click();
	await expect(dialog.getByTestId('db-login-created')).toHaveCount(0);
	await dialog.getByRole('button', { name: 'Cancel' }).click();
	await expect(page.getByTestId('db-logins').locator('li')).toHaveCount(2);

	// 5. Managed variables are locked: no edit or delete.
	await page.goto(`${project}/env/production`);
	const managed = page.getByTestId('variable-managed-row').filter({ hasText: 'DATABASE_URL' });
	await expect(managed.getByTestId('variable-managed')).toBeVisible();
	await expect(page.getByRole('button', { name: 'Change value of DATABASE_URL' })).toHaveCount(0);
	await expect(page.getByRole('button', { name: 'Delete DATABASE_URL' })).toHaveCount(0);

	expect(problems).toEqual([]);
});

test('database: replace the data with a point in time, then ready again', async ({ page }) => {
	test.setTimeout(60_000);
	const problems = watch(page);
	const project = await storefront(page);

	await page.goto(`${project}/env/production/database/backups`);
	await expect(page.getByTestId('restore-window')).toBeVisible();
	await page.getByRole('button', { name: 'Back up now' }).click();
	await expect(page.getByText('Backup started.')).toBeVisible();

	await page.getByRole('button', { name: 'Restore', exact: true }).click();
	const dialog = page.getByRole('dialog', { name: `Restore ${PROD_REF}` });
	await expect(dialog.getByText(/Your time zone:/)).toBeVisible();
	await expect(dialog.getByLabel('Time', { exact: true })).not.toHaveValue('');
	// A new database is the default; replacing this one is the scary choice.
	await expect(dialog.getByRole('radio', { name: /^A new database/ })).toBeChecked();
	await dialog.getByRole('radio', { name: /^This database/ }).check();
	await expect(dialog.getByRole('alert')).toContainText('after that point is lost');
	const submit = dialog.getByRole('button', { name: `Replace ${PROD_REF}` });
	await expect(submit).toBeDisabled();
	// Outside the window: said next to the field, input kept.
	await dialog.getByLabel('Time', { exact: true }).fill('2020-01-01T10:00:00');
	await dialog.getByLabel(`Type ${PROD_REF} to confirm`).fill(PROD_REF);
	await submit.click();
	await expect(dialog.getByText(/Earliest possible/)).toBeVisible();
	await expect(dialog.getByLabel('Time', { exact: true })).toHaveValue(/^2020-01-01T10:00/);
	// A time inside the window (one minute ago).
	const inside = await page.evaluate(() => {
		const d = new Date(Date.now() - 60_000);
		const p = (n: number) => String(n).padStart(2, '0');
		return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
	});
	await dialog.getByLabel('Time', { exact: true }).fill(inside);
	await submit.click();
	await expect(dialog).toHaveCount(0);
	await expect(page.getByTestId('db-progress')).toContainText('Restoring');
	await expect(header(page).getByText('Restoring')).toBeVisible();
	await expect(page.getByText(`${PROD_REF} is ready again.`)).toBeVisible({ timeout: 15_000 });
	await expect(header(page).getByText('Restoring')).toHaveCount(0);

	expect(problems).toEqual([]);
});

test('database: restore a backup into a new database, leaving this one alone', async ({ page }) => {
	test.setTimeout(60_000);
	const problems = watch(page);
	const project = await storefront(page);

	await page.goto(`${project}/env/production/database/backups`);
	await page.getByRole('button', { name: 'Restore', exact: true }).click();
	const dialog = page.getByRole('dialog', { name: `Restore ${PROD_REF}` });
	await dialog.getByText('To a backup', { exact: true }).click();
	await expect(dialog.getByLabel(`Type ${PROD_REF} to confirm`)).toHaveCount(0);
	await dialog.getByLabel('New environment').fill('restore-check');
	await dialog.getByRole('button', { name: 'Restore into a new database' }).click();
	await expect(dialog).toHaveCount(0);
	await expect(page.getByText('Restoring into a new database in restore-check.')).toBeVisible();
	await expect(page).toHaveURL(/\/env\/restore-check\/database/);
	await page.goto(`${project}/env/restore-check/database/backups`);
	await expect(page.getByTestId('restored-from')).toContainText(
		`Restored from ${PROD_REF}, backup`
	);
	// The source kept running.
	await page.goto(`${project}/env/production/database`);
	await expect(page.getByRole('heading', { name: 'Database', level: 1 })).toBeVisible();
	await expect(header(page).getByText('Restoring')).toHaveCount(0);

	expect(problems).toEqual([]);
});

test('database: failing backup retention is shown with its error', async ({ page }) => {
	const problems = watch(page);
	await page.goto('/?mock=demo');
	await expect(page).toHaveURL(/\/w\/acme$/);
	await page.goto('/w/acme/projects');
	await page.getByRole('link', { name: 'Checkout', exact: true }).first().click();
	await expect(page).toHaveURL(/\/p\/[^/]+$/);
	await page.goto(`${new URL(page.url()).pathname}/env/production/database/backups`);
	await expect(
		page.getByText(/Deleting backups older than the retention keeps failing/)
	).toBeVisible();
	await expect(page.getByText(/AccessDenied/)).toBeVisible();
	await expect(page.getByText(/of backups/)).toBeVisible();

	expect(problems).toEqual([]);
});

test.describe('maintenance seen from Jakarta', () => {
	test.use({ timezoneId: 'Asia/Jakarta' });

	test('database: planned work, maintenance window and what changed', async ({ page }) => {
		test.setTimeout(60_000);
		const problems = watch(page);
		const project = await storefront(page);
		await page.goto(`${project}/env/production/database`);

		// The demo plans a Postgres update in Sunday's window; people see when and what it does.
		const planned = page.getByTestId('planned-maintenance');
		await expect(planned.getByRole('heading', { name: 'Planned Postgres update' })).toBeVisible();
		await expect(planned).toContainText('Starts');
		await expect(planned).toContainText('Postgres 18.2: security fix');
		// Health: graphs over the last day first; a week shows the OOM kill, said in words too.
		const health = page.getByTestId('db-health');
		await expect(health.getByRole('slider', { name: 'Memory' })).toBeVisible();
		await health.getByText('7 days', { exact: true }).click();
		await expect(page.getByTestId('db-attention')).toContainText('Postgres ran out of memory');
		const memory = health.getByRole('slider', { name: 'Memory' });
		await memory.focus();
		await page.keyboard.press('End');
		await expect(memory).toHaveAttribute('aria-valuetext', /MiB|GiB/);
		const changes = page.getByTestId('db-changes');
		await expect(changes).toContainText('Out of memory');
		// Eight are shown; the settings change of five days ago is behind "Show all".
		await page
			.getByRole('region', { name: 'What changed' })
			.getByRole('button', { name: /^Show all/ })
			.click();
		await expect(changes).toContainText('Query timeout: 30 s → 60 s');

		await page.goto(`${project}/env/production/database/settings`);
		const pick = async (label: string, option: string) => {
			await page.getByLabel(label, { exact: true }).click();
			await page.getByRole('option', { name: option, exact: true }).click();
		};
		// Chosen in the viewer's zone (Jakarta), kept in UTC: 10:00 here is 03:00 UTC.
		await expect(page.getByLabel('Day', { exact: true })).toHaveText('Monday');
		await expect(page.getByLabel('Hour', { exact: true })).toHaveText('02:00–03:00');
		await pick('Day', 'Every day');
		await pick('Hour', '10:00–11:00');
		await page
			.locator('form')
			.filter({ has: page.getByLabel('Day') })
			.getByRole('button', { name: 'Save' })
			.click();
		await expect(page.getByText('Changes saved.')).toBeVisible();
		await pick('Day', 'No window');
		await expect(page.getByLabel('Hour', { exact: true })).toBeDisabled();
		await expect(
			page.getByText('Without a window, planned work starts 10 minutes after its notice.')
		).toBeVisible();

		await page.goto(`${project}/env/production/database`);
		await expect(page.getByTestId('db-changes')).toContainText(
			'Maintenance window: Monday 02:00–03:00 GMT+7 → Every day 10:00–11:00 GMT+7'
		);

		// Operators cancel planned work that has not started.
		await page.goto('/servers/databases');
		await page.getByRole('link', { name: PROD_REF }).click();
		await expect(page.locator('main')).toContainText('Every day 10:00–11:00 GMT+7');
		await page
			.getByTestId('planned-maintenance')
			.getByRole('button', { name: 'Cancel maintenance' })
			.click();
		const dialog = page.getByRole('alertdialog').or(page.getByRole('dialog'));
		await expect(dialog).toContainText('Cancel “Planned Postgres update”?');
		await dialog.getByRole('button', { name: 'Cancel maintenance' }).click();
		await expect(page.getByText('Planned maintenance canceled')).toBeVisible();
		await expect(page.getByTestId('planned-maintenance')).toHaveCount(0);

		expect(problems).toEqual([]);
	});
});

test('operators: database list, detail and move', async ({ page }) => {
	test.setTimeout(60_000);
	const problems = watch(page);
	// The hosted edition: a self-hosted server has no other server to move a database to.
	await page.goto(DEMO_CLOUD);
	await expect(page).toHaveURL(/\/w\/acme$/);

	await page.goto('/servers/databases');
	await expect(page.getByRole('link', { name: CHECKOUT_REF })).toBeVisible();
	await page.getByRole('link', { name: CHECKOUT_REF }).click();
	await expect(page.locator('main h1')).toHaveText(CHECKOUT_REF);
	await expect(page.getByRole('link', { name: 'db-free-1' })).toBeVisible();

	await header(page).getByRole('button', { name: 'Move' }).click();
	const dialog = page.getByRole('dialog', { name: `Move ${CHECKOUT_REF}` });
	await expect(dialog.getByLabel('Pick automatically')).toBeChecked();
	// The current server is up: no forced restore offered.
	await expect(dialog.getByText('Restore from backup storage')).toHaveCount(0);
	await dialog.getByRole('button', { name: 'Move' }).click();
	await expect(dialog).toHaveCount(0);
	await expect(header(page).getByText('Moving')).toBeVisible();
	await expect(page.getByText(new RegExp(`${CHECKOUT_REF} now runs on db-`))).toBeVisible({
		timeout: 15_000
	});

	// A server that went down: the move offers a restore from backup storage, with the warning.
	await page.evaluate(() => {
		const mock = (
			window as unknown as { oxariumMock?: { node: (h: string, s: string) => boolean } }
		).oxariumMock;
		mock?.node('db-paid-1', 'down');
	});
	await page.goto('/servers/databases');
	await page.getByRole('link', { name: PROD_REF }).click();
	await expect(header(page).getByText('Failed')).toBeVisible({ timeout: 15_000 });
	await header(page).getByRole('button', { name: 'Move' }).click();
	const forced = page.getByRole('dialog', { name: `Move ${PROD_REF}` });
	await expect(forced.getByText('Restore from backup storage')).toBeVisible({ timeout: 10_000 });
	await expect(forced.getByText(/last 60 seconds may be lost/)).toBeVisible();
	await forced.getByRole('button', { name: 'Cancel' }).click();

	expect(problems).toEqual([]);
});

test('database: paused and resumed from its settings', async ({ page }) => {
	const project = await storefront(page);
	await page.goto(`${project}/env/production/database/settings`);
	await page.getByRole('button', { name: 'Pause database' }).click();
	const dialog = page.getByRole('alertdialog');
	await expect(dialog).toContainText('Nothing can connect until you resume it');
	await dialog.getByRole('button', { name: 'Pause database' }).click();
	// Paused: the state says so, and the way back takes the place of the way in.
	await expect(header(page)).toContainText('Paused');
	await expect(page.getByRole('button', { name: 'Pause database' })).toHaveCount(0);
	await page.getByRole('button', { name: 'Resume database' }).click();
	// It comes back from its latest backup; ready again is the calm case and has no word.
	await expect(header(page)).not.toContainText('Paused');
	await expect(page.getByRole('button', { name: 'Pause database' })).toBeVisible({
		timeout: 30_000
	});
	await expect(header(page)).not.toContainText('Restoring');
});

test('database: an app that ran before its database is restarted from its page', async ({
	page
}) => {
	const problems = watch(page);
	const search = await project(page, 'Search');
	const stale = page.getByTestId('stale-services');

	await page.goto(`${search}/env/production/database`);
	await page.getByRole('button', { name: 'Create database' }).click();
	await expect(header(page).getByText('Ready')).toBeVisible({ timeout: 15_000 });
	await expect(stale).toContainText('DATABASE_URL included');

	// The project's own page says it at its services, and offers the same.
	await page
		.getByRole('navigation', { name: 'Project navigation' })
		.getByRole('link', { name: 'Today' })
		.click();
	await expect(stale).toContainText('Variables changed since these services started');
	await stale.getByRole('button', { name: 'Restart to apply' }).click();
	await expect(page.getByText('Restarting production.')).toBeVisible();
	await expect(stale).toHaveCount(0);

	await page.goBack();
	await expect(header(page).getByText('Ready')).toBeVisible();
	await expect(stale).toHaveCount(0);
	expect(problems).toEqual([]);
});

test('database: a new password keeps the old one until the restart, unless it leaked', async ({
	page
}) => {
	const project = await storefront(page);
	await page.goto(`${project}/env/production/database/settings`);
	const app = page.getByTestId('db-login-app');
	await expect(app).not.toContainText('The old password still works');

	// Not leaked (the answer already chosen): the old one keeps working until the app restarts.
	await app.getByRole('button', { name: 'Rotate the app password' }).click();
	const dialog = page.getByRole('dialog', { name: 'Rotate the app password?' });
	const question = dialog.getByTestId('db-rotate-question');
	await expect(question.getByRole('radio', { name: /^No/ })).toBeChecked();
	await dialog.getByRole('button', { name: 'Rotate' }).click();
	await expect(dialog).toHaveCount(0);
	await expect(app).toContainText('The old password still works until');

	// A second change while that one runs: only the leaked way goes through, and the dialog says so.
	await app.getByRole('button', { name: 'Rotate the app password' }).click();
	await dialog.getByRole('button', { name: 'Rotate' }).click();
	await expect(question.getByRole('alert')).toContainText('If it has leaked, choose Yes.');
	await expect(question.getByRole('radio', { name: /^Yes/ })).toBeFocused();
	await question.getByText('Yes', { exact: true }).click();
	await dialog.getByRole('button', { name: 'End it now' }).click();
	await expect(dialog).toHaveCount(0);
	await expect(app).not.toContainText('The old password still works');
});
