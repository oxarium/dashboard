import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

/** WCAG 2.2 AA violations of what is on screen now, one line per element. */
async function axe(page: Page): Promise<string[]> {
	// A toast half-way through its fade reads as low contrast: measure once things stand still.
	await page.evaluate(() =>
		Promise.allSettled(
			document
				.getAnimations()
				// A pulsing dot never ends; only what is on its way somewhere is waited for.
				.filter((animation) => Number.isFinite(animation.effect?.getComputedTiming().endTime))
				.map((animation) => animation.finished)
		)
	);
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
async function openProject(page: Page, name: string): Promise<void> {
	await page.goto('/?mock=demo');
	await expect(page).toHaveURL(/\/w\/acme$/);
	await page.goto('/w/acme/projects');
	await page.getByRole('link', { name, exact: true }).first().click();
	await expect(page).toHaveURL(/\/p\/[^/]+$/);
}

const projectNav = (page: Page) => page.getByRole('navigation', { name: 'Project navigation' });
/** The rows of one of the page's lists. */
const items = (page: Page, name: string) => page.getByRole('list', { name }).locator('> li');

const DIGEST = 'ghcr.io/acme/storefront-web@sha256:' + 'c0ffee'.repeat(10) + 'beef';

test('deploy: a branch of the linked repository, then images by digest', async ({ page }) => {
	test.setTimeout(90_000);
	const problems = watch(page);
	await openProject(page, 'Storefront');
	await projectNav(page).getByRole('link', { name: 'Compute' }).click();
	await expect(items(page, 'Services')).toHaveCount(4);

	// The dialog starts on the branch production deploys from, and says what production means.
	await page.getByRole('button', { name: 'Deploy', exact: true }).click();
	const dialog = page.getByRole('dialog', { name: 'Deploy to production' });
	await expect(dialog).toContainText('may wait for an admin');
	const ref = dialog.getByLabel('Branch or commit');
	await expect(ref).toHaveValue('main');
	expect(await axe(page)).toEqual([]);

	// An impossible name is caught before anything is sent.
	await ref.fill('my branch');
	await dialog.getByRole('button', { name: 'Deploy', exact: true }).click();
	await expect(dialog.getByText('Enter a branch name or a full 40-character')).toBeVisible();
	await expect(ref).toBeFocused();

	// A real branch: the deployment is listed at once, builds, and goes live.
	await ref.fill('release/december');
	await dialog.getByRole('button', { name: 'Deploy', exact: true }).click();
	await expect(dialog).toHaveCount(0);
	await expect(page).toHaveURL(/\/compute\/deployments$/);
	const rows = items(page, 'Deployments');
	await expect(rows.first()).toContainText('#8');
	await expect(rows.first()).toContainText('release/december');
	await expect(rows.first()).toContainText('Live', { timeout: 40_000 });

	// Images: a tag is refused per service, a digest deploys only that service.
	await page.getByRole('button', { name: 'Deploy', exact: true }).click();
	// The radio itself is visually hidden: people click its label.
	await dialog.getByText('Images', { exact: true }).click();
	await expect(dialog.getByRole('radio', { name: 'Images' })).toBeChecked();
	await dialog.getByRole('button', { name: 'Deploy', exact: true }).click();
	await expect(dialog.getByText('Enter at least one image.')).toHaveCount(1);
	await dialog.getByLabel('web', { exact: true }).fill('ghcr.io/acme/storefront-web:latest');
	await dialog.getByRole('button', { name: 'Deploy', exact: true }).click();
	await expect(dialog.getByText('Use an image with its digest')).toBeVisible();
	expect(await axe(page)).toEqual([]);
	await dialog.getByLabel('web', { exact: true }).fill(DIGEST);
	await dialog.getByRole('button', { name: 'Deploy', exact: true }).click();
	await expect(dialog).toHaveCount(0);
	await expect(rows.first()).toContainText('#9');
	await rows.first().getByRole('link').click();
	const sheet = page.getByRole('complementary', { name: 'Details' });
	await expect(sheet.getByRole('heading', { name: 'Builds' })).toBeVisible();
	await expect(sheet).toContainText('web');
	await expect(sheet).not.toContainText('nightly-report');

	expect(problems).toEqual([]);
});

test('service definitions: add, edit and delete in project settings', async ({ page }) => {
	test.setTimeout(60_000);
	const problems = watch(page);
	await openProject(page, 'Storefront');
	await projectNav(page).getByRole('link', { name: 'Settings' }).click();
	const list = items(page, 'Services');
	await expect(list).toHaveCount(4);
	await expect(list.filter({ hasText: 'nightly-report' })).toContainText('Cron');

	// Add: the name follows the service name rule; a worker has no port field.
	await page.getByRole('button', { name: 'Add service' }).click();
	const dialog = page.getByRole('dialog', { name: 'Add a service' });
	await dialog.getByLabel('Name').fill('Bad Name');
	await dialog.getByRole('button', { name: 'Save' }).click();
	await expect(dialog.getByText('Use 1–20 lowercase letters')).toBeVisible();
	await dialog.getByLabel('Name').fill('mailer');
	await expect(dialog.getByLabel('Port')).toBeVisible();
	await dialog.getByRole('combobox', { name: 'Kind' }).click();
	await page.getByRole('option', { name: 'Worker', exact: true }).click();
	await expect(dialog.getByLabel('Port')).toHaveCount(0);
	await dialog.getByRole('combobox', { name: 'Builder' }).click();
	await page.getByRole('option', { name: 'node', exact: true }).click();
	await dialog.getByLabel('Directory').fill('apps/mailer');
	await dialog.getByLabel('Start command').fill('node index.js');
	expect(await axe(page)).toEqual([]);
	await dialog.getByRole('button', { name: 'Save' }).click();
	await expect(dialog).toHaveCount(0);
	await expect(list).toHaveCount(5);
	const mailer = list.filter({ hasText: 'mailer' });
	await expect(mailer).toContainText('Worker');
	await expect(mailer).toContainText('node, apps/mailer');

	// Edit: what the repository's file sets is shown but cannot be changed here.
	await list.filter({ hasText: 'web' }).getByRole('button', { name: 'Edit web' }).click();
	const edit = page.getByRole('dialog', { name: 'Edit web' });
	await expect(edit.getByRole('combobox', { name: 'Builder' })).toBeDisabled();
	await expect(edit).toContainText('Set by oxarium.toml');
	await edit.getByLabel('Port').fill('0');
	await edit.getByRole('button', { name: 'Save' }).click();
	await expect(edit.getByText('Enter a port from 1 to 65535.')).toBeVisible();
	await edit.getByLabel('Port').fill('3000');
	await edit.getByRole('button', { name: 'Save' }).click();
	await expect(edit).toHaveCount(0);
	await expect(page.getByText('Service web saved.')).toBeVisible();

	// Delete: typed name. One that the repository's file names comes back, unless it goes there too.
	await list.filter({ hasText: 'web' }).getByRole('button', { name: 'Delete web' }).click();
	const running = page.getByRole('dialog', { name: 'Delete the service web?' });
	await expect(running).toContainText('oxarium.toml lists it too');
	await running.getByRole('button', { name: 'Cancel' }).click();
	await mailer.getByRole('button', { name: 'Delete mailer' }).click();
	const remove = page.getByRole('dialog', { name: 'Delete the service mailer?' });
	await expect(remove).not.toContainText('oxarium.toml');
	await remove.getByRole('textbox').fill('mailer');
	await remove.getByRole('button', { name: 'Delete service' }).click();
	await expect(list).toHaveCount(4);

	expect(await axe(page)).toEqual([]);
	expect(problems).toEqual([]);
});

test('database: the applied migrations are listed, newest first', async ({ page }) => {
	const problems = watch(page);
	await openProject(page, 'Storefront');
	await projectNav(page).getByRole('link', { name: 'Database' }).click();
	const applied = items(page, 'Migrations');
	await expect(applied).toHaveCount(4);
	await expect(applied.first()).toContainText('20261128_daily_report');
	await expect(applied.last()).toContainText('20261002_init');
	// The count sits beside the card's title.
	await expect(page.getByRole('heading', { name: /^Migrations\s*4$/ })).toBeVisible();
	expect(await axe(page)).toEqual([]);
	expect(problems).toEqual([]);
});
