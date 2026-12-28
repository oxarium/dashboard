import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { DEMO_CLOUD } from './screens';

/** WCAG 2.2 AA violations of what is on screen now, one line per element. */
async function axe(page: Page): Promise<string[]> {
	const builder = new AxeBuilder({ page });
	// Nobody reaches the page behind a dialog, and what the dialog covers of it depends on how far it was scrolled.
	if (await page.getByRole('dialog').count()) builder.include('[role="dialog"]');
	const result = await builder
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
		document.addEventListener('securitypolicyviolation', (event) => {
			console.error(`Content Security Policy violation: ${event.violatedDirective}`);
		});
	});
});

/** Signs in to the demo (Rani: owner) and opens a project by name. */
/** The demo project; `cloud`: as the hosted edition shows it (tiers, plans). */
async function openProject(page: Page, name: string, cloud = false): Promise<void> {
	await page.goto(cloud ? DEMO_CLOUD : '/?mock=demo');
	await expect(page).toHaveURL(/\/w\/acme$/);
	await page.goto('/w/acme/projects');
	await page.getByRole('link', { name, exact: true }).first().click();
	// Client-side navigation commits once the project's data is loaded.
	await page.waitForURL(/\/p\/[^/]+$/);
}

const projectNav = (page: Page) => page.getByRole('navigation', { name: 'Project navigation' });
const tabs = (page: Page) => page.getByRole('navigation', { name: 'Compute' });
/** The rows of one of the page's lists (direct children: a domain row holds a list itself). */
const items = (page: Page, name: string) => page.getByRole('list', { name }).locator('> li');

test('compute: services, a rollback that goes live, a custom domain, log search', async ({
	page
}) => {
	test.setTimeout(90_000);
	const problems = watch(page);
	await openProject(page, 'Storefront');

	// The project navigation leads to the selected environment's services.
	await projectNav(page).getByRole('link', { name: 'Compute' }).click();
	await expect(page).toHaveURL(/\/env\/production\/compute$/);
	await expect(page.getByRole('heading', { name: 'Compute', level: 1 })).toBeVisible();
	const services = items(page, 'Services');
	await expect(services).toHaveCount(4);
	await expect(services.filter({ hasText: 'nightly-report' })).toContainText('Scheduled');
	await expect(services.filter({ hasText: 'worker' })).toContainText('Running');

	// Deployments: the one that runs is marked. Roll back to the one before it.
	await tabs(page).getByRole('link', { name: 'Deployments' }).click();
	const rows = items(page, 'Deployments');
	await expect(rows.first()).toContainText('#7');
	await expect(rows.first()).toContainText('Live');
	await rows.filter({ hasText: '#6' }).getByRole('link').click();
	const sheet = page.getByRole('complementary', { name: 'Details' });
	await expect(sheet.getByRole('heading', { name: 'Builds' })).toBeVisible();
	await sheet.getByRole('button', { name: 'Roll back to this' }).click();
	// The confirmation names the environment and the deployment.
	const confirm = page.getByRole('alertdialog', { name: 'Roll production back to #6?' });
	await expect(confirm).toContainText('Database migrations are not undone.');
	await confirm.getByRole('button', { name: 'Roll back to this' }).click();
	await expect(confirm).toHaveCount(0);
	// A new deployment reuses #6's images, releases, and becomes the live one.
	await expect(rows.first()).toContainText('#8');
	await expect(rows.first()).toContainText('Rollback to #6');
	await expect(rows.first()).toContainText('Live', { timeout: 30_000 });
	await expect(rows.filter({ hasText: '#7' })).not.toContainText('Live');

	// Domains: a pasted address is cleaned up; the records to create are listed.
	await tabs(page).getByRole('link', { name: 'Domains' }).click();
	await page.getByRole('button', { name: 'Add domain' }).click();
	const add = page.getByRole('dialog');
	await add.getByLabel('Domain').fill('not a domain');
	await add.getByRole('button', { name: 'Add domain' }).click();
	await expect(add.getByText('Enter a domain like shop.example.com.')).toBeVisible();
	await add.getByLabel('Domain').fill('https://Shop.Example.com/');
	await add.getByRole('button', { name: 'Add domain' }).click();
	const domain = items(page, 'Domains').filter({ hasText: 'shop.example.com' });
	await expect(domain).toContainText('Waiting for the TXT record');
	await expect(domain).toContainText('_oxarium.shop.example.com');
	// The mock finds one more record per check; then the certificate is issued.
	await domain.getByRole('button', { name: 'Check now' }).click();
	await expect(domain).toContainText('Waiting for DNS');
	await domain.getByRole('button', { name: 'Check now' }).click();
	await expect(domain).toContainText('Active', { timeout: 30_000 });
	// Removing asks first and names the domain.
	await domain.getByRole('button', { name: 'Remove shop.example.com' }).click();
	const remove = page.getByRole('alertdialog', { name: 'Remove shop.example.com?' });
	await remove.getByRole('button', { name: 'Remove' }).click();
	await expect(page.locator('main').getByText('shop.example.com', { exact: true })).toHaveCount(0);

	// Logs: search narrows what is shown.
	await tabs(page).getByRole('link', { name: 'Logs' }).click();
	const log = page.getByRole('log');
	await expect(log.locator('li').first()).toBeVisible();
	await page.getByRole('searchbox', { name: 'Search logs' }).fill('healthz');
	await expect(log.locator('li').first()).toContainText('/healthz');
	await expect(log.locator('li').filter({ hasNotText: 'healthz' })).toHaveCount(0);

	expect(problems).toEqual([]);
});

test('compute: a failed deploy says why, and the first-run state says what to do', async ({
	page
}) => {
	const problems = watch(page);
	await openProject(page, 'Checkout');

	// Today leads with the problem.
	const needs = page
		.locator('section[data-card]')
		.filter({ has: page.getByRole('heading', { name: /^Needs you/ }) });
	await expect(needs).toContainText(/Deploy #\d+ failed/);
	await needs.getByRole('link', { name: 'Open' }).click();
	await expect(page).toHaveURL(/\/env\/production\/compute\/deployments$/);
	const failed = items(page, 'Deployments').first();
	await expect(failed).toContainText('The new version did not get ready');
	// What was serving before still is.
	await expect(items(page, 'Deployments').nth(1)).toContainText('Live');
	await failed.getByRole('link').click();
	const sheet = page.getByRole('complementary', { name: 'Details' });
	await expect(sheet.getByRole('alert')).toContainText('exited with code 2');
	await expect(sheet.getByRole('alert')).toContainText('The previous deployment keeps serving.');
	// Its output is read from the end, where the reason stands. Earlier lines come in above, and
	// what was on top stays in view.
	const output = sheet.getByRole('log').locator('li');
	await expect(output.last()).toContainText('New instances removed');
	await expect(output.filter({ hasText: 'MIDTRANS_SERVER_KEY is not set' })).toBeVisible();
	await expect(output).toHaveCount(500);
	const top = /Fetched \d+ of 600 packages/.exec(await output.first().innerText())![0];
	const older = sheet.getByRole('button', { name: 'Load older' });
	await older.click();
	await expect(output.first()).toContainText('Detected');
	await expect(older).toHaveCount(0);
	await expect(output.filter({ hasText: top })).toBeInViewport();
	await page.keyboard.press('Escape');

	// A project with nothing deployed: one line and the command, no numbers.
	await openProject(page, 'Billing API');
	await projectNav(page).getByRole('link', { name: 'Compute' }).click();
	await expect(page.getByText('Nothing is deployed to production yet.')).toBeVisible();
	await expect(page.getByText('oxa deploy --env production')).toBeVisible();

	expect(problems).toEqual([]);
});

test('deploy plan: lock hazards with the online form, files run after the switch', async ({
	page
}) => {
	const problems = watch(page);
	await openProject(page, 'Storefront');
	await projectNav(page).getByRole('link', { name: 'Compute' }).click();
	await tabs(page).getByRole('link', { name: 'Deployments' }).click();
	const live = items(page, 'Deployments').filter({ hasText: 'Live' }).first();
	await live.getByRole('link').click();
	const sheet = page.getByRole('complementary', { name: 'Details' });
	const plan = sheet.getByRole('region', { name: /Migrations/ });
	await expect(plan).toContainText('0013_orders_customer_index.sql');
	await expect(plan).toContainText('writes to the table wait until it is done');
	await expect(plan).toContainText('CREATE INDEX CONCURRENTLY orders_customer_idx');
	await expect(plan.getByText('After the switch', { exact: true })).toBeVisible();
	await expect(plan).toContainText('Files after the switch ran: 1.');
	await page.keyboard.press('Escape');

	expect(problems).toEqual([]);
});

test('deploys: connect a repository, add a GitHub account, settings, disconnect', async ({
	page
}) => {
	const problems = watch(page);
	await openProject(page, 'Checkout');
	await projectNav(page).getByRole('link', { name: 'Settings' }).click();
	const card = page.getByRole('region', { name: 'Deploys' });
	await expect(card.getByText('No repository connected')).toBeVisible();

	// Pick a repository of the account the workspace already connected.
	await card.getByRole('button', { name: 'Connect a repository' }).click();
	const dialog = page.getByRole('dialog', { name: 'Connect a repository' });
	await dialog.getByRole('button', { name: 'Connect', exact: true }).click();
	await expect(dialog.getByText('Choose a repository.')).toBeVisible();
	await dialog.getByRole('searchbox', { name: 'Search repositories' }).fill('check');
	const repositories = dialog
		.locator('label')
		.filter({ has: page.locator('input[name=repository]') });
	await expect(repositories).toHaveCount(1);
	await repositories.filter({ hasText: 'acme-id/checkout' }).click();
	await expect(dialog.getByLabel('Production branch')).toHaveAttribute(
		'placeholder',
		'Default: main'
	);
	await dialog.getByRole('combobox', { name: 'Previews' }).click();
	await page.getByRole('option', { name: 'Every branch' }).click();
	await dialog.getByRole('button', { name: 'Connect', exact: true }).click();
	await expect(dialog).toHaveCount(0);
	await expect(card.getByRole('link', { name: 'acme-id/checkout' })).toHaveAttribute(
		'href',
		'https://github.com/acme-id/checkout'
	);
	await expect(card).toContainText('main deploys production');
	await expect(card).toContainText('Previews: every branch');

	// Settings apply at once; a wrong number of days is caught on the field.
	const approval = card.getByRole('switch', {
		name: 'Wait for an admin before deploying to production'
	});
	await approval.click();
	await expect(approval).toBeChecked();
	const days = card.getByLabel('Remove an idle preview after');
	await days.fill('0');
	await days.blur();
	await expect(card.getByText('Enter 1 to 90 days.')).toBeVisible();
	await days.fill('14');
	await days.blur();
	await expect(card.getByText('Enter 1 to 90 days.')).toHaveCount(0);
	// The field is locked while the change is saved.
	await expect(days).toBeEnabled();
	await expect(days).toHaveValue('14');
	await page.reload();
	await expect(card.getByLabel('Remove an idle preview after')).toHaveValue('14');
	await expect(approval).toBeChecked();

	// Adding a GitHub account leaves for GitHub and comes back to the workspace, linked.
	await card.getByRole('button', { name: 'Change' }).click();
	await dialog.getByRole('button', { name: 'Add another account' }).click();
	await expect(page.getByText('rani-wijaya connected')).toBeVisible();
	await expect(page).toHaveURL(/\/w\/acme$/);
	await page.goBack();
	await expect(page).toHaveURL(/\/settings$/);
	await card.getByRole('button', { name: 'Change' }).click();
	await dialog.getByRole('combobox', { name: 'GitHub account' }).click();
	await page.getByRole('option', { name: 'rani-wijaya' }).click();
	await expect(repositories.filter({ hasText: 'rani-wijaya/landing' })).toBeVisible();
	await dialog.getByRole('button', { name: 'Cancel' }).click();
	await expect(dialog).toBeHidden();

	// A private registry: the address is cleaned up, the password is never shown again.
	const registries = page.getByRole('region', { name: 'Private registries' });
	await registries.getByRole('button', { name: 'Add registry' }).click();
	const registry = page.getByRole('dialog', { name: 'Add registry' });
	await registry.getByRole('button', { name: 'Save' }).click();
	await expect(registry.getByText('Required.').first()).toBeVisible();
	await registry.getByLabel('Registry').fill('https://Registry.Example.com:5000/acme/web');
	await registry.getByLabel('Username').fill('deploy-bot');
	await registry.getByLabel('Password or token', { exact: true }).fill('s3cret-token');
	await registry.getByRole('button', { name: 'Save' }).click();
	await expect(registry).toBeHidden();
	const row = registries.getByRole('listitem').filter({ hasText: 'registry.example.com:5000' });
	await expect(row).toContainText('deploy-bot');
	await expect(page.locator('body')).not.toContainText('s3cret-token');
	await row.getByRole('button', { name: 'Remove registry.example.com:5000' }).click();
	await page
		.getByRole('alertdialog', { name: 'Remove the sign-in for registry.example.com:5000?' })
		.getByRole('button', { name: 'Remove' })
		.click();
	await expect(row).toHaveCount(0);

	// Disconnecting asks first and names the repository.
	await card.getByRole('button', { name: 'Disconnect' }).click();
	await page
		.getByRole('alertdialog', { name: 'Disconnect acme-id/checkout?' })
		.getByRole('button', { name: 'Disconnect' })
		.click();
	await expect(card.getByText('No repository connected')).toBeVisible();

	expect(problems).toEqual([]);
});

test('scale: what the tier does not allow is said in the unit of the control', async ({ page }) => {
	const problems = watch(page);
	await openProject(page, 'Storefront', true);
	await page.goto(page.url() + '/env/preview/compute/services');
	const services = items(page, 'Services');
	await expect(services.first()).toBeVisible();
	await services
		.first()
		.getByRole('button', { name: /^Actions: / })
		.click();
	await page.getByRole('menuitem', { name: 'Scale' }).click();
	const dialog = page.getByRole('dialog', { name: /^Scale / });
	await dialog.getByRole('combobox', { name: 'Memory' }).click();
	await page.getByRole('option', { name: '1 GiB' }).click();
	await dialog.getByRole('combobox', { name: 'CPU' }).click();
	await page.getByRole('option', { name: '1', exact: true }).click();
	await dialog.getByRole('button', { name: 'Save' }).click();
	await expect(dialog.getByText('This tier allows at most 256 MiB')).toBeVisible();
	await expect(dialog.getByText('This tier allows at most 0.25')).toBeVisible();
	await expect(dialog.getByRole('combobox', { name: 'Memory' })).toHaveAttribute(
		'aria-invalid',
		'true'
	);

	// Within the tier it saves.
	await dialog.getByRole('combobox', { name: 'Memory' }).click();
	await page.getByRole('option', { name: '256 MiB' }).click();
	await dialog.getByRole('combobox', { name: 'CPU' }).click();
	await page.getByRole('option', { name: '0.25', exact: true }).click();
	await dialog.getByRole('button', { name: 'Save' }).click();
	await expect(dialog).toHaveCount(0);
	expect(problems).toEqual([]);
});

test('scale on a self-hosted server: no tier, no CPU number, the room said on the field', async ({
	page
}) => {
	const problems = watch(page);
	await openProject(page, 'Storefront');
	await page.goto(page.url() + '/env/preview/compute/services');
	const services = items(page, 'Services');
	await services
		.first()
		.getByRole('button', { name: /^Actions: / })
		.click();
	await page.getByRole('menuitem', { name: 'Scale' }).click();
	const dialog = page.getByRole('dialog', { name: /^Scale / });
	await expect(dialog.getByText(/Tier/)).toHaveCount(0);
	await expect(dialog.getByRole('combobox', { name: 'CPU' })).toHaveCount(0);
	await expect(
		dialog.getByText('CPU is shared: a service gets what the server has free.')
	).toBeVisible();
	expect(await axe(page)).toEqual([]);

	// Ten instances of 8 GiB do not fit, ten of today's size do: the size is too big, and the
	// field says, in its own words, the largest size for ten.
	await dialog.getByLabel('Instances').fill('10');
	await dialog.getByRole('combobox', { name: 'Size' }).click();
	await page.getByRole('option', { name: '8 GiB RAM' }).click();
	await dialog.getByRole('button', { name: 'Save' }).click();
	await expect(
		dialog.getByText(
			/^Too large for this server\. At most [\d.]+ (MiB|GiB) per instance right now\.$/
		)
	).toBeVisible();
	await expect(dialog.getByRole('combobox', { name: 'Size' })).toHaveAttribute(
		'aria-invalid',
		'true'
	);

	// Two instances that never sleep save, on the free tier too.
	await dialog.getByLabel('Instances').fill('2');
	await dialog.getByRole('combobox', { name: 'Size' }).click();
	await page.getByRole('option', { name: '512 MiB RAM' }).click();
	await dialog.getByRole('combobox', { name: 'Sleep when idle' }).click();
	await page.getByRole('option', { name: 'Never' }).click();
	await dialog.getByRole('button', { name: 'Save' }).click();
	await expect(dialog).toHaveCount(0);
	expect(problems).toEqual([]);
});

test('logs: live tail follows new lines, filters them, and stops', async ({ page }) => {
	const problems = watch(page);
	await openProject(page, 'Storefront');
	await page.goto(page.url() + '/env/production/compute/logs');
	const live = page.getByRole('button', { name: 'Live' });
	await expect(live).toHaveAttribute('aria-pressed', 'false');
	await live.click();
	await expect(live).toHaveAttribute('aria-pressed', 'true');
	await expect(page.getByRole('status').filter({ hasText: 'Following new lines' })).toBeVisible();
	// The range and the refresh button belong to the search, not to the tail.
	await expect(page.getByRole('combobox', { name: 'Time range' })).toHaveCount(0);
	const log = page.getByRole('log');
	await expect(log.locator('li').nth(4)).toBeVisible({ timeout: 15_000 });
	// Newest on top: the first line's time is never older than the second's.
	const times = await log
		.locator('li time')
		.evaluateAll((nodes) => nodes.slice(0, 2).map((node) => node.getAttribute('datetime') ?? ''));
	expect(times[0]! >= times[1]!).toBe(true);
	expect(await axe(page)).toEqual([]);

	// The text filter applies to what has arrived and to what comes next.
	await page.getByRole('searchbox', { name: 'Search logs' }).fill('healthz');
	await expect(log.locator('li').first()).toContainText('/healthz', { timeout: 15_000 });
	await expect(log.locator('li').filter({ hasNotText: 'healthz' })).toHaveCount(0);

	// Stopping returns to the search, and no line arrives after that.
	await page.getByRole('searchbox', { name: 'Search logs' }).fill('');
	await live.click();
	await expect(page.getByRole('combobox', { name: 'Time range' })).toBeVisible();
	await expect(page.getByText('Following new lines')).toHaveCount(0);
	expect(problems).toEqual([]);
});

test('tier: an operator moves a service to paid, and larger sizes then save', async ({ page }) => {
	const problems = watch(page);
	await openProject(page, 'Storefront', true);
	await page.goto(page.url() + '/env/preview/compute/services');
	const services = items(page, 'Services');
	const open = async () => {
		await services
			.first()
			.getByRole('button', { name: /^Actions: / })
			.click();
		await page.getByRole('menuitem', { name: 'Scale' }).click();
	};
	await open();
	const dialog = page.getByRole('dialog', { name: /^Scale / });
	await expect(dialog.getByText('Tier: Free')).toBeVisible();
	expect(await axe(page)).toEqual([]);
	await dialog.getByRole('button', { name: 'Move to paid' }).click();
	await expect(page.getByText(/is now on the Paid tier\./)).toBeVisible();
	await expect(dialog).toHaveCount(0);

	await open();
	await expect(dialog.getByText('Tier: Paid')).toBeVisible();
	await dialog.getByRole('combobox', { name: 'Memory' }).click();
	await page.getByRole('option', { name: '1 GiB' }).click();
	await dialog.getByRole('button', { name: 'Save' }).click();
	await expect(dialog).toHaveCount(0);
	expect(problems).toEqual([]);
});

test('operators: remove the GitHub App, a project says so, register it again', async ({ page }) => {
	const problems = watch(page);
	await page.goto('/?mock=demo');
	await expect(page).toHaveURL(/\/w\/acme$/);
	await page.goto('/servers/github');
	const servers = page.getByRole('navigation', { name: 'Server navigation' });
	await expect(servers.getByRole('link', { name: 'GitHub' })).toHaveAttribute(
		'aria-current',
		'page'
	);
	const app = page.getByRole('region', { name: 'oxarium-acme' });
	await expect(app.getByRole('link', { name: 'Open on GitHub' })).toHaveAttribute(
		'href',
		'https://github.com/apps/oxarium-acme'
	);
	await expect(app).toContainText('918274');

	// Removing asks for the app's name.
	await page.getByRole('button', { name: 'Remove app' }).click();
	const confirm = page.getByRole('dialog', { name: 'Remove the GitHub App' });
	const remove = confirm.getByRole('button', { name: 'Remove app' });
	await expect(remove).toBeDisabled();
	await confirm.getByRole('textbox').fill('oxarium-acme');
	await remove.click();
	await expect(page.getByText('GitHub App removed.')).toBeVisible();
	await expect(page.getByRole('heading', { name: 'No GitHub App yet' })).toBeVisible();

	// A project cannot connect one of its repositories now, and an operator is shown the way.
	await page.goto('/w/acme/projects');
	await page.getByRole('link', { name: 'Checkout', exact: true }).first().click();
	await projectNav(page).getByRole('link', { name: 'Settings' }).click();
	await page
		.getByRole('region', { name: 'Deploys' })
		.getByRole('button', { name: 'Connect a repository' })
		.click();
	const dialog = page.getByRole('dialog', { name: 'Connect a repository' });
	// By its address a repository needs no app.
	await expect(dialog.getByLabel('Repository address')).toBeVisible();
	await dialog.getByText('GitHub App', { exact: true }).click();
	await expect(dialog.getByText('GitHub is not set up on this server yet.')).toBeVisible();
	await dialog.getByRole('link', { name: 'Register the GitHub App' }).click();
	await expect(page).toHaveURL(/\/servers\/github$/);

	// The form leaves for GitHub (the API's hand-off page) and GitHub sends the operator back
	// with a code, which is used once and taken out of the address bar.
	await page.getByRole('button', { name: 'Register on GitHub' }).click();
	await expect(page.getByText('GitHub App registered.')).toBeVisible();
	// The code leaves the address bar once the registration is in.
	await page.waitForURL(/\/servers\/github$/);
	await expect(page.getByRole('region', { name: 'oxarium-acme' })).toContainText('1204771');

	// A code that GitHub did not issue is refused, and the way to start again stays.
	await page.goto('/servers/github?code=forged&state=forged');
	await expect(page.getByRole('region', { name: 'oxarium-acme' })).toBeVisible();
	expect(problems).toEqual([]);
});

test('compute: a service is paused and resumed', async ({ page }) => {
	await openProject(page, 'Storefront');
	await projectNav(page).getByRole('link', { name: 'Compute' }).click();
	// Overview first; the actions on a service are on its tab.
	await tabs(page).getByRole('link', { name: 'Services' }).click();
	const worker = items(page, 'Services').filter({ hasText: 'worker' });
	await expect(worker).toContainText('Running');

	// Pausing takes it off the air, so it asks first.
	await worker.getByRole('button', { name: 'Actions: worker' }).click();
	await page.getByRole('menuitem', { name: 'Pause' }).click();
	const dialog = page.getByRole('alertdialog');
	await expect(dialog).toContainText('Pause worker?');
	await dialog.getByRole('button', { name: 'Pause' }).click();
	await expect(worker).toContainText('Paused');
	// The way back is in view, not in a menu.
	await expect(worker.getByRole('button', { name: 'Actions: worker' })).toHaveCount(0);
	await worker.getByRole('button', { name: 'Resume: worker' }).click();
	await expect(worker).toContainText(/Starting|Running/);
	await expect(worker.getByRole('button', { name: 'Resume: worker' })).toHaveCount(0);
});

test('a service that runs is deleted where it runs, in one step', async ({ page }) => {
	const problems = watch(page);
	await openProject(page, 'Storefront');
	await projectNav(page).getByRole('link', { name: 'Compute' }).click();
	await tabs(page).getByRole('link', { name: 'Services' }).click();
	const services = items(page, 'Services');
	const worker = services.filter({ hasText: 'worker' });
	await worker.getByRole('button', { name: 'Actions: worker' }).click();
	await page.getByRole('menuitem', { name: 'Delete' }).click();
	const dialog = page.getByRole('dialog', { name: 'Delete the service worker?' });
	await expect(dialog).toContainText('It stops in every environment');
	expect(await axe(page)).toEqual([]);
	await dialog.getByRole('textbox').fill('worker');
	await dialog.getByRole('button', { name: 'Delete service' }).click();
	await expect(dialog).toHaveCount(0);
	await expect(page.getByText('Service worker deleted.')).toBeVisible();
	await expect(worker).toHaveCount(0);
	expect(problems).toEqual([]);
});
