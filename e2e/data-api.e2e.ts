import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { askDataApi } from './agent';

/** WCAG 2.2 AA violations of what is on screen now, one line per element. */
async function axe(page: Page): Promise<string[]> {
	const result = await new AxeBuilder({ page })
		.withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
		.analyze();
	return result.violations.flatMap((violation) =>
		violation.nodes.map(
			(node) => `${violation.id}: ${node.target.join(' ')} ${node.failureSummary?.slice(0, 260)}`
		)
	);
}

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
const limits = (page: Page) => card(page).getByTestId('data-api-limits');

/** Switches it on in production's settings; the app's own server skips RLS. */
async function switchOn(page: Page, project: string): Promise<void> {
	await page.goto(`${project}/env/production/database/settings`);
	await card(page).getByRole('button', { name: 'Turn on' }).click();
	await enableDialog(page).getByText('No, my server sees every row').click();
	await enableDialog(page).getByRole('button', { name: 'Turn on' }).click();
	await expect(enableDialog(page)).toHaveCount(0);
}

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
	await page.reload();
	await expect(reason).toHaveCount(0);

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

test('data API: the figures of its traffic choose the chart, and a request has a time limit', async ({
	page
}) => {
	const problems = watch(page);
	const project = await storefront(page);
	await switchOn(page, project);

	await page.goto(`${project}/env/production/database`);
	const traffic = page.getByRole('region', { name: 'Data API traffic', exact: true });
	const chart = traffic.getByTestId('data-api-chart');
	await expect(traffic.getByRole('radio', { name: /^Requests \d/ })).toBeChecked();
	await expect(chart).toContainText('Per 30 minutes');
	await traffic.getByText('7 days').click();
	await expect(chart).toContainText('Per 3 hours');
	await traffic.getByText('Response time (p95)').click();
	await expect(
		traffic.getByRole('radio', { name: /^Response time \(p95\) \d+ ms$/ })
	).toBeChecked();
	await expect(chart).toContainText('Per hour');
	// The arrow keys move the choice, as in any group of radios.
	await page.keyboard.press('ArrowLeft');
	await expect(traffic.getByRole('radio', { name: /^Failed \(5xx\)/ })).toBeChecked();
	await expect(chart).toContainText('Per 3 hours');

	expect(await axe(page)).toEqual([]);

	// Rows, and seconds by who asks, with one sentence about what a long limit costs.
	await page.goto(`${project}/env/production/database/settings`);
	await expect(limits(page)).toContainText('Rows 1,000');
	await expect(limits(page)).toContainText('Not signed in 3 s');
	await limits(page).getByRole('button', { name: 'Edit Limits per request' }).click();
	const dialog = page.getByRole('dialog', { name: 'Limits per request' });
	await expect(dialog).toContainText("can hold all of the project's database connections");
	await dialog.getByLabel('Not signed in').fill('61');
	await dialog.getByRole('button', { name: 'Save' }).click();
	await expect(dialog.getByText('Between 1 and 60 seconds.')).toBeVisible();
	await expect(dialog.getByLabel('Not signed in')).toBeFocused();
	expect(await axe(page)).toEqual([]);
	await dialog.getByLabel('Not signed in').fill('2.5');
	await dialog.getByLabel('Rows').fill('10001');
	await dialog.getByRole('button', { name: 'Save' }).click();
	await expect(dialog.getByText('A whole number from 1 to 10,000.')).toBeVisible();
	await dialog.getByLabel('Rows').fill('500');
	await dialog.getByRole('button', { name: 'Save' }).click();
	await expect(dialog).toHaveCount(0);
	// Nothing that opens data: no sign-in is asked for.
	await expect(recent(page)).toHaveCount(0);
	await expect(limits(page)).toContainText('Rows 500');
	await expect(limits(page)).toContainText('Not signed in 2.5 s');
	await expect(limits(page)).toContainText('Signed in 8 s');
	expect(await axe(page)).toEqual([]);
	expect(problems).toEqual([]);
});

test('data API: realtime is switched on for the project, then for one table', async ({ page }) => {
	const problems = watch(page);
	const project = await storefront(page);
	await switchOn(page, project);
	const tables = `${project}/env/production/database/tables`;
	const settings = `${project}/env/production/database/settings`;
	const table = page.getByRole('switch', { name: 'Realtime' });

	// While the project has it off, no table offers it.
	await page.goto(tables);
	await page.getByRole('button', { name: /^products(\s|$)/ }).click();
	await expect(page.getByTestId('table-api-state')).toHaveText('Data API: Open');
	await expect(table).toHaveCount(0);

	// Every channel is public, so it says that before, and asks for a recent sign-in.
	await page.goto(settings);
	const whole = card(page).getByRole('switch', { name: 'Realtime' });
	await expect(whole).not.toBeChecked();
	await whole.click();
	const ask = page.getByRole('alertdialog');
	await expect(ask).toContainText('Anyone with the publishable key can join any public channel');
	expect(await axe(page)).toEqual([]);
	await page.evaluate(() => sessionStorage.setItem('oxarium-mock-stale-sign-in', '1'));
	await ask.getByRole('button', { name: 'Turn on' }).click();
	await recent(page).getByLabel('Authenticator code or recovery code').fill('demo-rec1-0001');
	await recent(page).getByRole('button', { name: 'Confirm' }).click();
	await expect(ask).toHaveCount(0);
	await expect(whole).toBeChecked();

	// Private channels only: closing asks for no sign-in, opening again does.
	const only = card(page).getByRole('switch', { name: 'Private channels only' });
	await expect(only).not.toBeChecked();
	await page.evaluate(() => sessionStorage.setItem('oxarium-mock-stale-sign-in', '1'));
	await only.click();
	await expect(ask).toContainText('Open public channels end');
	expect(await axe(page)).toEqual([]);
	await ask.getByRole('button', { name: 'Turn on' }).click();
	await expect(only).toBeChecked();
	await expect(recent(page)).toHaveCount(0);
	await only.click();
	await expect(ask).toContainText('Allow public channels?');
	await ask.getByRole('button', { name: 'Allow' }).click();
	await recent(page).getByLabel('Authenticator code or recovery code').fill('demo-rec2-0002');
	await recent(page).getByRole('button', { name: 'Confirm' }).click();
	await expect(only).not.toBeChecked();

	// One switch per table; a view has none, and a table's own stays after a reload.
	await page.goto(tables);
	await page.getByRole('button', { name: /^products(\s|$)/ }).click();
	await expect(table).not.toBeChecked();
	await table.click();
	await expect(table).toBeChecked();
	expect(await axe(page)).toEqual([]);
	await page.reload();
	await expect(table).toBeChecked();
	await page.getByRole('button', { name: /^active_customers(\s|$)/ }).click();
	await expect(table).toHaveCount(0);
	await page.getByRole('button', { name: /^products(\s|$)/ }).click();
	await table.click();
	await expect(table).not.toBeChecked();

	// Off ends what is open: it warns, and asks for no sign-in.
	await page.goto(settings);
	await page.evaluate(() => sessionStorage.setItem('oxarium-mock-stale-sign-in', '1'));
	await whole.click();
	await expect(ask).toContainText('Open connections end');
	await ask.getByRole('button', { name: 'Turn off' }).click();
	await expect(recent(page)).toHaveCount(0);
	await expect(whole).not.toBeChecked();
	expect(problems).toEqual([]);
});

test("data API: an agent's request says what it opens before it is approved", async ({ page }) => {
	const problems = watch(page);
	const project = await storefront(page);
	const asked = { enabled: true, server_bypasses_rls: true, anon_timeout_ms: 10_000 };
	expect(await askDataApi(page, project, asked)).toBe(202);

	await page.goto('/w/acme/approvals');
	const row = page.getByRole('listitem').filter({ hasText: 'Change the Data API' });
	await expect(row).toContainText('switch the Data API on; in production 2 tables open');
	await expect(row).toContainText('The mobile app reads products without our server.');
	await row.getByRole('button', { name: 'Approve' }).click();

	// The dialog of the switch itself, with production's list as it is now.
	const dialog = enableDialog(page);
	const changes = dialog.getByTestId('data-api-changes');
	await expect(changes).toContainText('Time limit per request: Not signed in');
	await expect(changes).toContainText('3 s → 10 s');
	await expect(changes).toContainText(
		'If your server keeps customers apart with RLS, their rows will mix.'
	);
	const preview = dialog.getByTestId('data-api-preview');
	await expect(preview.getByRole('region', { name: /^Open/ })).toContainText('public.products');
	await expect(preview.getByRole('region', { name: /^No policy/ })).toContainText('public.orders');
	expect(await axe(page)).toEqual([]);

	// Approving switches it on, so it needs a recent sign-in like the switch.
	await page.evaluate(() => sessionStorage.setItem('oxarium-mock-stale-sign-in', '1'));
	await dialog.getByRole('button', { name: 'Approve' }).click();
	await recent(page).getByLabel('Authenticator code or recovery code').fill('demo-rec1-0001');
	await recent(page).getByRole('button', { name: 'Confirm' }).click();
	await expect(dialog).toHaveCount(0);
	await expect(page.getByText('Approved and applied.')).toBeVisible();
	await expect(row).toHaveCount(0);

	await page.goto(`${project}/env/production/database/settings`);
	await expect(card(page).getByRole('row', { name: /^production On / })).toBeVisible();
	await expect(limits(page)).toContainText('Not signed in 10 s');
	expect(problems).toEqual([]);
});

test('data API: a request over a setting that has changed since cannot be approved', async ({
	page
}) => {
	const problems = watch(page);
	const project = await storefront(page);
	await switchOn(page, project);
	expect(await askDataApi(page, project, { anon_timeout_ms: 60_000 })).toBe(202);
	await page.reload();
	await limits(page).getByRole('button', { name: /^Edit/ }).click();
	const form = page.getByRole('dialog', { name: 'Limits per request' });
	await form.getByLabel('Signed in', { exact: true }).fill('20');
	await form.getByRole('button', { name: 'Save' }).click();
	await expect(limits(page)).toContainText('Signed in 20 s');

	// Approved from the project's own page: the same dialog, which opens nothing here.
	await page.goto(project);
	const row = page
		.getByTestId('today-needs')
		.getByRole('listitem')
		.filter({ hasText: 'Change the Data API' });
	await row.getByRole('button', { name: 'Approve' }).click();
	const dialog = page.getByRole('dialog', { name: 'Change the Data API?' });
	await expect(dialog.getByTestId('data-api-changes')).toContainText('3 s → 60 s');
	await expect(dialog.getByTestId('data-api-preview')).toHaveCount(0);
	await dialog.getByRole('button', { name: 'Approve' }).click();
	await expect(dialog.getByRole('alert')).toContainText('Reject this request');
	await dialog.getByRole('button', { name: 'Cancel' }).click();

	// It is still there, to be rejected.
	await row.getByRole('button', { name: 'Reject' }).click();
	await page.getByRole('dialog').getByRole('button', { name: 'Reject' }).click();
	await expect(row).toHaveCount(0);
	expect(problems).toEqual([]);
});
