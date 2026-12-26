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

test.beforeEach(async ({ page }) => {
	await page.addInitScript(() => {
		localStorage.setItem('locale', 'en');
		sessionStorage.setItem('oxarium-mock-latency', '0');
	});
});

async function storefront(page: Page): Promise<string> {
	await page.goto('/?mock=demo');
	await expect(page).toHaveURL(/\/w\/acme$/);
	await page.goto('/w/acme/projects');
	await page.getByRole('link', { name: 'Storefront', exact: true }).first().click();
	await expect(page).toHaveURL(/\/p\/[^/]+$/);
	return new URL(page.url()).pathname;
}

const card = (page: Page) => page.getByRole('region', { name: 'Data API', exact: true });
const enableDialog = (page: Page) => page.getByRole('dialog', { name: 'Turn on the Data API?' });
const recent = (page: Page) => page.getByRole('dialog', { name: "Confirm it's you" });

test('data API: the switch shows what it opens, asks for a recent sign-in, turns off', async ({
	page
}) => {
	const problems = watch(page);
	const project = await storefront(page);
	await page.goto(`${project}/env/production/database/settings`);

	await expect(card(page).getByTestId('data-api-state')).toContainText('Off');

	// Before anything changes: open, open without a policy, and closed with its reason.
	await card(page).getByRole('button', { name: 'Turn on' }).click();
	const dialog = enableDialog(page);
	const preview = dialog.getByTestId('data-api-preview');
	await expect(preview.getByRole('region', { name: /^Open/ })).toContainText('public.customers');
	// Granted by the project's SQL with RLS off: switching on takes that grant back, so it is
	// closed, and listed without unfolding with the reason the project can fix.
	await expect(preview.getByRole('region', { name: /^Open/ })).not.toContainText('public.events');
	await expect(preview.getByRole('region', { name: /^No policy/ })).toContainText('public.orders');
	const closed = preview.getByTestId('data-api-group-closed');
	await expect(closed.getByRole('heading')).toContainText('Closed');
	for (const table of ['public.events', 'public.order_items'])
		await expect(closed.getByRole('listitem').filter({ hasText: table })).toContainText('RLS off');
	// The rest of what stays closed is one line until opened.
	const view = closed.getByRole('listitem').filter({ hasText: 'public.active_customers' });
	await expect(view).toBeHidden();
	await closed.getByRole('button', { name: /^Show \d+ more$/ }).click();
	await expect(view).toContainText('View skips RLS');

	// Tables already use RLS, so the project says whether its own server obeys it: nothing chosen.
	const server = dialog.getByTestId('data-api-server');
	await expect(server.getByRole('radio', { checked: true })).toHaveCount(0);
	await dialog.getByRole('button', { name: 'Turn on' }).click();
	await expect(server.getByRole('alert')).toHaveText('Choose one.');
	await expect(recent(page)).toHaveCount(0);
	await server.getByText('No, my server sees every row').click();
	await expect(server.getByRole('alert')).toHaveCount(0);

	// Switching on needs a recent sign-in: cancel and nothing happened, nothing said.
	await page.evaluate(() => sessionStorage.setItem('oxarium-mock-stale-sign-in', '1'));
	await dialog.getByRole('button', { name: 'Turn on' }).click();
	await expect(recent(page)).toBeVisible();
	await recent(page).getByRole('button', { name: 'Cancel' }).click();
	await expect(recent(page)).toHaveCount(0);
	await expect(page.locator('[data-sonner-toast]')).toHaveCount(0);
	await expect(dialog).toBeVisible();

	// A server too old for it says so in the dialog.
	await page.evaluate(() => sessionStorage.setItem('oxarium-mock-data-api-old', '1'));
	await dialog.getByRole('button', { name: 'Turn on' }).click();
	await expect(recent(page)).toBeVisible();
	await recent(page).getByLabel('Authenticator code or recovery code').fill('demo-rec1-0001');
	await recent(page).getByRole('button', { name: 'Confirm' }).click();
	await expect(dialog.getByRole('alert')).toHaveText(
		'Update this server before turning on the Data API.'
	);
	await page.evaluate(() => sessionStorage.removeItem('oxarium-mock-data-api-old'));
	await dialog.getByRole('button', { name: 'Turn on' }).click();
	await expect(dialog).toHaveCount(0);

	// Each environment answers at its own address; production at the root, a preview below it.
	const production = card(page).getByTestId('data-api-env-production');
	await expect(production).toContainText('On', { timeout: 10_000 });
	await expect(production).toContainText(/https:\/\/\w+\.apps\.example\.com(\s|$)/);
	const others = await card(page)
		.locator('[data-testid^="data-api-env-"]:not([data-testid="data-api-env-production"])')
		.allInnerTexts();
	for (const row of others) if (row.includes('https://')) expect(row).toContain('/preview/');

	// A reason comes with any state; with `on` the last change is not applied yet. One line, in
	// the row of its environment.
	await page.evaluate(() => sessionStorage.setItem('oxarium-mock-data-api-pending', '1'));
	await page.reload();
	const reason = card(page)
		.getByTestId('data-api-env-production')
		.getByTestId('data-api-env-reason');
	await expect(reason).toContainText('not applied yet');
	await expect(card(page).getByTestId('data-api-env-production')).toContainText('On');
	expect((await reason.boundingBox())!.height).toBeLessThanOrEqual(20);
	await page.evaluate(() => sessionStorage.removeItem('oxarium-mock-data-api-pending'));

	// What one request may take: rows, and seconds for each of the three who ask.
	await expect(card(page)).toContainText('3 s for visitors, 8 s for users, 8 s for your server');
	await card(page).getByRole('button', { name: 'Edit limits' }).click();
	const limits = page.getByRole('dialog', { name: 'Limits of a request' });
	await limits.getByLabel('Seconds for users').fill('90');
	await limits.getByRole('button', { name: 'Save' }).click();
	await expect(limits.getByText('Between 1 and 60.')).toBeVisible();
	await limits.getByLabel('Seconds for users').fill('2.5');
	await limits.getByRole('button', { name: 'Save' }).click();
	await expect(limits).toHaveCount(0);
	await expect(card(page)).toContainText('3 s for visitors, 2.5 s for users, 8 s for your server');
	await page.reload();
	await expect(reason).toHaveCount(0);

	// How much it is asked and how fast it answers stands among its database's graphs, over the
	// same time: one crosshair moves them all.
	await page.goto(`${project}/env/production/database`);
	const health = page.getByTestId('db-health');
	await expect(page.getByTestId('db-graph-api-requests')).toContainText(
		/Per minute, [\d,]+ in all/
	);
	await expect(page.getByTestId('db-graph-api-time')).toContainText(/95% within \d+ ms/);
	await health.getByRole('slider', { name: 'API response time' }).focus();
	await page.keyboard.press('Home');
	for (const name of ['CPU', 'API requests', 'API response time'])
		await expect(health.getByRole('slider', { name, exact: true })).toHaveAttribute(
			'aria-valuenow',
			'0'
		);
	await page.goto(`${project}/env/production/database/settings`);

	// The answer is a setting of its own; obeying RLS warns first and asks for no sign-in.
	const bypass = card(page).getByRole('switch', { name: 'App server skips RLS' });
	await expect(bypass).toBeChecked();
	await bypass.click();
	const obey = page.getByRole('alertdialog');
	await expect(obey).toContainText('only the rows a policy gives to the role app');
	await obey.getByRole('button', { name: 'Obey RLS' }).click();
	await expect(recent(page)).toHaveCount(0);
	await expect(bypass).not.toBeChecked();

	// Switching off asks for no sign-in, even with the session an hour old.
	await page.evaluate(() => sessionStorage.setItem('oxarium-mock-stale-sign-in', '1'));
	await card(page).getByRole('button', { name: 'Turn off' }).click();
	await page.getByRole('alertdialog').getByRole('button', { name: 'Turn off' }).click();
	await expect(recent(page)).toHaveCount(0);
	await expect(card(page).getByTestId('data-api-state')).toContainText('Off');
	await page.goto(`${project}/env/production/database`);
	await expect(page.getByTestId('db-graph-storage')).toBeVisible();
	await expect(page.getByTestId('db-graph-api-requests')).toHaveCount(0);
	expect(problems).toEqual([]);
});

test('data API: tables say what callers may do, a new table is closed until it has a policy', async ({
	page
}) => {
	const problems = watch(page);
	const project = await storefront(page);
	await page.goto(`${project}/env/production/database/settings`);
	await card(page).getByRole('button', { name: 'Turn on' }).click();
	await enableDialog(page).getByText('Yes, I keep customers apart with RLS').click();
	await enableDialog(page).getByRole('button', { name: 'Turn on' }).click();
	await expect(enableDialog(page)).toHaveCount(0);

	// The app's server obeys RLS: a table with RLS and no policy for it looks empty to it.
	await expect(
		page.getByRole('region', { name: 'Advice' }).getByTestId('advice-no_policy_for_server').first()
	).toContainText("No policy lets your app's server see this table.");

	// The advice names a table without RLS; its fix shows the SQL before it runs.
	const advice = page.getByRole('region', { name: 'Advice' });
	const noRls = advice.getByTestId('advice-table_without_rls').first();
	await expect(noRls).toContainText('Closed to the Data API because RLS is off.');
	await expect(noRls).toContainText('Info');
	await noRls.getByRole('button', { name: /^Fix / }).click();
	const fix = page.getByRole('alertdialog');
	// What it does, before it runs: while the app's server obeys RLS, it loses the rows too.
	await expect(fix.getByTestId('advice-effect')).toHaveText(
		'Without a policy, nobody sees its rows through the Data API.'
	);
	await expect(fix.getByTestId('advice-server-warning')).toBeVisible();
	await expect(fix.getByTestId('advice-sql')).toContainText('enable row level security');
	await fix.getByRole('button', { name: 'Run fix' }).click();
	await expect(page.locator('[data-sonner-toast]').filter({ hasText: 'Fixed.' })).toBeVisible();

	// The list: a table without a policy says nobody can read it yet.
	await page.goto(`${project}/env/production/database/tables`);
	await page.getByRole('button', { name: /^orders(\s|$)/ }).click();
	await expect(page.getByTestId('table-api-state')).toHaveText('Data API: No policy');
	await expect(
		page.getByText('Nobody can read this table through the Data API yet.')
	).toBeVisible();

	// A new table: RLS on by default; off, it is closed and the SQL switches the automatic RLS off.
	// The policy is chosen from ready ones, each saying what it lets whom do.
	await page.getByRole('button', { name: 'New table' }).click();
	const form = page.getByRole('dialog', { name: 'New table' });
	// The close button is last in the DOM: opening puts the focus on the form, not on it.
	await expect(form.getByRole('button', { name: 'Close' })).not.toBeFocused();
	await form.getByLabel('Name', { exact: true }).fill('notes');
	await form.getByLabel('Column name 1').fill('body');
	const rls = form.getByRole('switch', { name: 'Row level security' });
	await expect(rls).toBeChecked();
	await form.getByText('SQL', { exact: true }).click();
	const sql = form.getByTestId('new-table-sql');
	await rls.click();
	await expect(form.getByTestId('rls-off-line')).toHaveText(
		"Closed to the Data API. Only your app's server can read it."
	);
	await expect(sql).toContainText('alter table public.notes disable row level security;');
	await rls.click();
	await expect(form.getByTestId('policy-line')).toHaveText(
		'Nobody can read this table through the Data API yet.'
	);
	await form.getByText("Only the row's owner").click();
	await expect(form.getByTestId('policy-line')).toHaveText(
		'Each user sees and changes only their own rows.'
	);
	await expect(sql).toContainText('alter table public.notes enable row level security;');
	await expect(sql).toContainText('using (user_id = (select auth.uid()))');
	// While the app's server obeys RLS, the form gives it every row of the new table, unless unticked.
	await expect(form.getByTestId('new-table-server-policy').getByRole('checkbox')).toBeChecked();
	await expect(sql).toContainText(
		'create policy "App server" on public.notes for all to app using (true) with check (true);'
	);
	// Taller than the window with its SQL open: the title and the buttons stand still.
	await expect(form.getByRole('button', { name: 'Create table' })).toBeInViewport();
	await expect(form.getByRole('heading', { name: 'New table' })).toBeInViewport();
	await form.getByRole('button', { name: 'Create table' }).click();
	await expect(form).toHaveCount(0);
	await expect(page.getByRole('heading', { name: 'public.notes' })).toBeVisible();
	await expect(page.getByTestId('table-api-state')).toHaveText('Data API: Open');
	expect(problems).toEqual([]);
});
