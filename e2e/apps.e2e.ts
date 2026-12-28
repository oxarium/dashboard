import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';

/** How many apps the sample catalogue has. */
const OFFERED = JSON.parse(readFileSync('src/lib/mock/apps-catalog.json', 'utf8')).apps.length;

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
	await page.goto('/?mock=demo');
	await expect(page).toHaveURL(/\/w\/acme$/);
});

test('an app from the store: found, installed with one click, open', async ({ page }) => {
	const problems = watch(page);
	// Who begins with a new project finds the way too.
	await page.goto('/w/acme/projects');
	await expect(page.getByRole('link', { name: 'Install an app' })).toBeVisible();
	await page.getByRole('button', { name: 'Create project' }).click();
	await page.getByRole('dialog').getByRole('link', { name: 'App store' }).click();
	await expect(page).toHaveURL(/\/w\/acme\/apps$/);
	const list = page.getByTestId('apps');
	// The popular ones first, then every one by what it is for.
	await expect(list.getByRole('listitem')).toHaveCount(8 + OFFERED);
	await expect(list.getByRole('heading').first()).toHaveText('Popular');

	// Looked for, the best match is the first: no groups.
	await page.getByRole('searchbox', { name: 'Search apps' }).fill('blog');
	await expect(list.getByRole('link').first()).toHaveText('Ghost');
	await expect(list.getByRole('heading')).toHaveCount(0);
	await page.getByRole('searchbox', { name: 'Search apps' }).fill('wordpress');
	await list.getByRole('link', { name: 'WordPress' }).click();

	await expect(page.getByRole('heading', { level: 1, name: 'WordPress' })).toBeVisible();
	await expect(page.getByLabel('Name')).toHaveValue('WordPress');
	await expect(page.getByTestId('app-plan')).toContainText('mariadb');
	await page.getByRole('button', { name: 'Install' }).click();

	// The project opens at once, its services come up, then it can be opened.
	await expect(page).toHaveURL(/\/p\/[^/]+$/);
	await expect(page.getByTestId('app-installing').getByRole('listitem')).toHaveCount(2);
	await expect(page.getByRole('link', { name: 'Open app' })).toBeVisible({ timeout: 20_000 });
	const card = page.getByTestId('app-card');
	await expect(card).toContainText('html');
	await expect(card).toContainText('No backup yet');

	// What its services may take stands in the compose file, and the database with its disk runs once:
	// there is nothing of it to scale.
	const home = page.url();
	await page.goto(home + '/env/production/compute/services');
	const actions = (name: string) => page.getByRole('button', { name: `Actions: ${name}` });
	await actions('wordpress').click();
	await page.getByRole('menuitem', { name: 'Scale' }).click();
	const dialog = page.getByRole('dialog', { name: /^Scale / });
	await expect(dialog.getByText('Memory and CPU are set in the compose file.')).toBeVisible();
	await expect(dialog.getByLabel('Instances')).toHaveCount(0);
	await dialog.getByRole('button', { name: 'Save' }).click();
	await expect(dialog).toHaveCount(0);
	await actions('db').click();
	await expect(page.getByRole('menuitem', { name: 'Restart' })).toBeVisible();
	await expect(page.getByRole('menuitem', { name: 'Scale' })).toHaveCount(0);
	// Nor to change or delete alone.
	await expect(page.getByRole('menuitem', { name: 'Settings' })).toHaveCount(0);
	await expect(page.getByRole('menuitem', { name: 'Delete' })).toHaveCount(0);
	await page.keyboard.press('Escape');
	await page.goto(home + '/settings');
	await expect(page.getByRole('heading', { name: 'Environments' })).toBeVisible();
	await expect(page.getByRole('button', { name: 'Add service' })).toHaveCount(0);

	// A second one gets a name that is free.
	await page.goto('/w/acme/apps/wordpress');
	await expect(page.getByLabel('Name')).toHaveValue('WordPress 2');
	expect(problems).toEqual([]);
});

test('in Indonesian the apps speak it too', async ({ page }) => {
	const problems = watch(page);
	await page.addInitScript(() => localStorage.setItem('locale', 'id'));
	await page.goto('/w/acme/apps');
	const list = page.getByTestId('apps');
	const search = page.getByRole('searchbox');
	// Found by a word of either language, described in the one that is chosen.
	for (const word of ['Menghubungkan', 'connects']) {
		await search.fill(word);
		await expect(list.getByRole('listitem').filter({ hasText: 'n8n' })).toContainText(
			'Menghubungkan aplikasi Anda'
		);
	}
	await list.getByRole('link', { name: 'n8n' }).click();
	await expect(page.getByText('Menghubungkan aplikasi Anda')).toBeVisible();
	await page.getByText('Pengaturan lain').click();
	await expect(page.getByLabel('Zona waktu')).toHaveAttribute('placeholder', 'UTC');
	expect(problems).toEqual([]);
});

test('an app that needs Postgres shares one, or brings its own', async ({ page }) => {
	const problems = watch(page);
	await page.goto('/w/acme/apps/nextcloud');
	const plan = page.getByTestId('app-plan');
	await expect(plan).toContainText('Shared Postgres');
	await expect(plan).not.toContainText('postgres:');
	await page.getByText('Its own Postgres').click();
	await expect(plan).toContainText('postgres:');
	await page.getByText('Shared Postgres').first().click();
	await expect(plan).not.toContainText('postgres:');
	await page.getByRole('button', { name: 'Install' }).click();
	await expect(page.getByRole('link', { name: 'Open app' })).toBeVisible({ timeout: 30_000 });

	// How to sign in: the password is there, and hidden until asked for.
	const card = page.getByTestId('app-card');
	await expect(card.getByTestId('app-user')).toHaveText('admin');
	await expect(card.getByTestId('app-password')).toHaveText(/^•+$/);
	await card.getByRole('button', { name: 'Show password' }).click();
	await expect(card.getByTestId('app-password')).toHaveText(/^\w{12,}/);

	// The Postgres it shares: who is in it, and its backups.
	await card.getByRole('link', { name: 'Shared Postgres' }).click();
	await expect(page.getByRole('heading', { level: 1, name: 'Postgres for apps' })).toBeVisible();
	await expect(page.getByTestId('apps-database').getByRole('listitem')).toHaveCount(1);
	await page.getByRole('button', { name: 'Restore', exact: true }).waitFor();
	await page.getByTestId('apps-database').getByRole('link', { name: 'Nextcloud' }).click();
	await expect(page.getByRole('heading', { level: 1, name: 'Nextcloud' })).toBeVisible();
	expect(problems).toEqual([]);
});

const FILE = `services:
  web:
    image: nginx:1.29
    ports: ["8080:80"]
    volumes:
      - /srv/site:/usr/share/nginx/html
    environment:
      TITLE: \${TITLE:?Title of the page}
      SUBTITLE: \${SUBTITLE}
      SESSION_SECRET: \${SESSION_SECRET}
`;

test('an own docker-compose.yml: looked at while it is written, then installed', async ({
	page
}) => {
	const problems = watch(page);
	await page.goto('/w/acme/apps');
	await page.getByRole('link', { name: 'Your own docker-compose' }).click();
	const editor = page.getByRole('textbox', { name: 'docker-compose.yml' });
	await editor.fill(FILE);

	// What stands in the way, on its line, and the button leads there.
	const errors = page.getByTestId('app-errors');
	await expect(errors).toContainText('Use a named volume.');
	await errors.getByRole('button', { name: 'Line 6' }).click();
	await expect(editor).toBeFocused();
	expect(
		await editor.evaluate((el: HTMLTextAreaElement) =>
			el.value.slice(el.selectionStart, el.selectionEnd).trim()
		)
	).toBe('- /srv/site:/usr/share/nginx/html');

	// A folder beside the file is a disk, and the page says so.
	await editor.fill(FILE.replace('/srv/site', './site'));
	await expect(errors).toHaveCount(0);
	await expect(page.getByTestId('app-plan')).toContainText('nginx:1.29');
	await expect(page.getByTestId('app-notes')).toContainText('This folder becomes a disk');

	// What the file leaves open is asked, and pressing the button first says so.
	await page.getByRole('button', { name: 'Install' }).click();
	await expect(page.getByLabel('Name')).toBeFocused();
	await page.getByLabel('Name').fill('Site');
	// Who wrote the file knows whether a name may stay empty; a secret is made when it does.
	await expect(page.getByLabel('SUBTITLE')).toHaveAttribute('placeholder', 'Can stay empty');
	await page.getByLabel('SUBTITLE').fill('And below it');
	await expect(page.getByLabel('SESSION_SECRET')).toBeHidden();
	await page.getByText('More settings').click();
	await expect(page.getByLabel('SESSION_SECRET')).toHaveAttribute('placeholder', 'Made for you');
	await page.getByRole('button', { name: 'Install' }).click();
	await expect(page.getByLabel('Title of the page')).toBeFocused();
	await page.getByLabel('Title of the page').fill('Hello');
	await page.getByRole('button', { name: 'Install' }).click();
	await expect(page).toHaveURL(/\/p\/[^/]+$/);
	await expect(page.getByRole('link', { name: 'Open app' })).toBeVisible({ timeout: 20_000 });

	// It is changed where it runs.
	await page.getByRole('link', { name: 'Change the file' }).click();
	await expect(page.getByRole('heading', { level: 1, name: 'Change Site' })).toBeVisible();
	await expect(editor).toHaveValue(/\.\/site:\/usr\/share\/nginx\/html/);
	// What was answered at the install is not asked again.
	await expect(page.getByTestId('app-plan')).toContainText('nginx:1.29');
	await expect(page.getByLabel('Title of the page')).toHaveCount(0);
	await expect(page.getByRole('heading', { name: 'Settings' })).toHaveCount(0);
	await page.getByRole('button', { name: 'Update' }).click();
	await expect(page).toHaveURL(/\/p\/[^/]+$/);
	expect(problems).toEqual([]);
});

test('a file that cannot be read names its line', async ({ page }) => {
	await page.goto('/w/acme/apps/compose');
	await page
		.getByRole('textbox', { name: 'docker-compose.yml' })
		.fill('services:\n  web:\n    image: a\n      ports: b\n');
	await expect(
		page.getByTestId('app-errors').getByRole('button', { name: 'Line 4' })
	).toBeVisible();
});

test('a newer version is one confirmed click', async ({ page }) => {
	// An install, half an update and a whole one.
	test.slow();
	await page.goto('/w/acme/apps/memos');
	await page.getByRole('button', { name: 'Install' }).click();
	await expect(page.getByRole('link', { name: 'Open app' })).toBeVisible({ timeout: 20_000 });
	await page.evaluate(() => sessionStorage.setItem('oxarium-mock-app-update', '1'));
	await page.reload();
	const card = page.getByTestId('app-card');
	await card.waitFor();
	const update = page.getByRole('button', { name: 'Update', exact: true });
	const dialog = page.getByRole('alertdialog', { name: 'Update Memos?' });
	await update.click();
	await dialog.getByRole('button', { name: 'Update' }).click();
	await expect(dialog).toHaveCount(0);

	// Its disks are backed up first, and nothing stops before its images are there: until then it
	// can be called off.
	const coming = page.getByTestId('app-updating');
	await expect(coming).toContainText('Backing up first');
	await expect(coming).toContainText('0 of 1 images', { timeout: 10_000 });
	await expect(update).toHaveCount(0);
	await coming.getByRole('button', { name: 'Cancel update' }).click();
	await expect(page.getByText('Update canceled.')).toBeVisible();
	await expect(coming).toHaveCount(0);

	await update.click();
	await dialog.getByRole('button', { name: 'Update' }).click();
	await expect(coming).toContainText('Updating');
	await expect(coming).toHaveCount(0, { timeout: 20_000 });
	await expect(update).toHaveCount(0);
});

test('an install that fails is tried again from its page', async ({ page }) => {
	const problems = watch(page);
	await page.goto('/w/acme/apps/ghost');
	await page.evaluate(() => sessionStorage.setItem('oxarium-mock-app-fails', '1'));
	await page.getByRole('button', { name: 'Install' }).click();
	await expect(page.getByRole('heading', { name: 'The install failed' })).toBeVisible({
		timeout: 20_000
	});
	await page.getByRole('button', { name: 'Try again' }).click();
	await expect(page.getByRole('heading', { name: 'Installing' })).toBeVisible();
	await expect(page.getByRole('link', { name: 'Open app' })).toBeVisible({ timeout: 20_000 });
	expect(problems).toEqual([]);
});

/** Installs an app and waits until it answers. */
async function install(page: Page, slug: string): Promise<void> {
	await page.goto(`/w/acme/apps/${slug}`);
	await page.getByRole('button', { name: 'Install' }).click();
	await expect(page.getByRole('link', { name: 'Open app' })).toBeVisible({ timeout: 20_000 });
}

test('an app is backed up by hand, restored, and the restore taken back', async ({ page }) => {
	test.slow();
	const problems = watch(page);
	await install(page, 'uptime-kuma');
	await page.getByTestId('app-backed-up').getByRole('link', { name: 'No backup yet' }).click();
	await expect(page.getByRole('heading', { level: 1, name: 'Backups' })).toBeVisible();
	await expect(page.getByTestId('app-backup-facts')).toContainText('Next');

	const rows = page.getByTestId('app-backup');
	await page.getByRole('button', { name: 'Back up now' }).click();
	await expect(rows).toHaveCount(1);
	await expect(rows).toContainText('By hand');
	const restore = rows.getByRole('button', { name: /^Restore to/ });
	await expect(restore).toBeVisible({ timeout: 15_000 });

	// Its version runs already, so there is nothing to choose.
	await restore.click();
	const dialog = page.getByRole('dialog', { name: 'Restore Uptime Kuma?' });
	await expect(dialog).toContainText('24 hours');
	await expect(dialog.getByRole('radio')).toHaveCount(0);
	await dialog.getByRole('button', { name: 'Restore' }).click();
	await expect(dialog).toHaveCount(0);
	const way = page.getByTestId('app-restore');
	await expect(way).toContainText('Restoring');
	await expect(way.getByRole('button', { name: 'Cancel' })).toBeVisible();

	const back = page.getByTestId('app-restored');
	await expect(back).toContainText('Restored', { timeout: 20_000 });
	await expect(way).toHaveCount(0);
	await back.getByRole('button', { name: 'Go back' }).click();
	const sure = page.getByRole('alertdialog', { name: 'Go back to before the restore?' });
	await sure.getByRole('button', { name: 'Go back' }).click();
	await expect(sure).toHaveCount(0);
	await expect(back).toHaveCount(0);
	await expect(way).toHaveCount(0, { timeout: 20_000 });
	expect(problems).toEqual([]);
});

test('the nights of an app: what went wrong, an older version, what is backed up', async ({
	page
}) => {
	const problems = watch(page);
	await page.evaluate(() => sessionStorage.setItem('oxarium-mock-app-nights', '9'));
	await install(page, 'wordpress');
	await page.goto(page.url() + '/backups');
	const rows = page.getByTestId('app-backup');
	await expect(rows).toHaveCount(9);
	await expect(rows.nth(1)).toContainText('The storage did not answer.');
	await expect(rows.nth(1).getByRole('button')).toHaveCount(0);
	await expect(rows.nth(2)).toContainText('Made while the app was writing');

	// One from before the last update comes back with the version of then, unless somebody says no.
	await rows
		.nth(6)
		.getByRole('button', { name: /^Restore to/ })
		.click();
	const dialog = page.getByRole('dialog', { name: 'Restore WordPress?' });
	await expect(dialog.getByRole('radio', { name: 'From that time' })).toBeChecked();
	// Its database is a service of its own, on a disk like the rest.
	await expect(dialog).toContainText('with its data from');
	await expect(dialog).not.toContainText('database');
	await dialog.getByRole('radio', { name: 'Current' }).check();
	await dialog.getByRole('button', { name: 'Cancel' }).click();
	await expect(dialog).toHaveCount(0);

	const settings = page.getByTestId('app-backup-settings');
	const stop = settings.getByRole('switch', { name: 'Stop the app for each backup' });
	await expect(stop).not.toBeChecked();
	await stop.click();
	await expect(stop).toBeChecked();
	const disk = settings.getByRole('switch', { name: /^Disk/ }).first();
	await disk.click();
	await expect(disk).not.toBeChecked();
	await expect(settings).toContainText('Not in the backups');
	expect(problems).toEqual([]);
});

test('a restore says whether the database of an app comes back', async ({ page }) => {
	const problems = watch(page);
	await page.evaluate(() => sessionStorage.setItem('oxarium-mock-app-nights', '9'));
	await install(page, 'nextcloud');
	await page.goto(page.url() + '/backups');
	await expect(page.getByTestId('app-backup-settings')).toContainText(/Database \S+\s+Included/);
	const restore = page.getByTestId('app-backup').getByRole('button', { name: /^Restore to/ });
	const dialog = page.getByRole('dialog', { name: 'Restore Nextcloud?' });
	await restore.first().click();
	await expect(dialog).toContainText('with its files and database from');
	await expect(dialog).not.toContainText('stays as it is');
	await dialog.getByRole('button', { name: 'Cancel' }).click();
	await expect(dialog).toHaveCount(0);

	// One from before its server saved databases.
	await restore.last().click();
	await expect(dialog).toContainText('with its files from');
	await expect(dialog).toContainText("The app's database stays as it is now.");
	await dialog.getByRole('link', { name: 'Its own backups' }).click();
	await expect(page).toHaveURL(/\/apps\/database/);
	expect(problems).toEqual([]);
});

test('an update whose backup failed goes on only when somebody says so', async ({ page }) => {
	test.slow();
	await install(page, 'memos');
	await page.evaluate(() => {
		sessionStorage.setItem('oxarium-mock-app-update', '1');
		sessionStorage.setItem('oxarium-mock-app-backup-fails', '1');
	});
	await page.reload();
	await page.getByRole('button', { name: 'Update', exact: true }).click();
	const dialog = page.getByRole('alertdialog', { name: 'Update Memos?' });
	await dialog.getByRole('button', { name: 'Update' }).click();
	const unsaved = page.getByTestId('app-update-unsaved');
	await expect(unsaved).toContainText('its backup failed', { timeout: 15_000 });
	await expect(unsaved).toContainText('The storage did not answer.');
	await unsaved.getByRole('button', { name: 'Update without a backup' }).click();
	const sure = page.getByRole('alertdialog', { name: 'Update Memos without a backup?' });
	await sure.getByRole('button', { name: 'Update without a backup' }).click();
	const coming = page.getByTestId('app-updating');
	await expect(coming).toContainText('Updating');
	await expect(unsaved).toHaveCount(0);
	await expect(coming).toHaveCount(0, { timeout: 20_000 });
	await expect(page.getByRole('button', { name: 'Update', exact: true })).toHaveCount(0);
});

test('disks that went with a lost server: the app waits for somebody', async ({ page }) => {
	test.slow();
	await install(page, 'memos');
	await page.evaluate(() => sessionStorage.setItem('oxarium-mock-app-disks-lost', '1'));
	await page.reload();
	const lost = page.getByTestId('app-disks-lost');
	await expect(lost).toContainText('Its disks were on the lost server.');
	// No backup of it, so there is only one way on.
	await expect(lost.getByRole('link', { name: 'Restore' })).toHaveCount(0);
	await lost.getByRole('button', { name: 'Start empty' }).click();
	const sure = page.getByRole('alertdialog', { name: 'Start Memos with empty disks?' });
	await sure.getByRole('button', { name: 'Start empty' }).click();
	await expect(lost).toHaveCount(0);
	await expect(page.getByTestId('app-updating')).toHaveCount(0, { timeout: 20_000 });

	// With a backup it is brought back.
	await page.goto(page.url() + '/backups');
	await page.getByRole('button', { name: 'Back up now' }).click();
	const restore = page.getByTestId('app-backup').getByRole('button', { name: /^Restore to/ });
	await expect(restore).toBeVisible({ timeout: 15_000 });
	await page.evaluate(() => sessionStorage.setItem('oxarium-mock-app-disks-lost', '1'));
	await page.reload();
	await expect(lost).toBeVisible();
	await restore.click();
	const dialog = page.getByRole('dialog', { name: 'Restore Memos?' });
	await expect(dialog).not.toContainText('24 hours');
	await dialog.getByRole('button', { name: 'Restore' }).click();
	await expect(page.getByTestId('app-restore')).toContainText('Restoring');
	await expect(lost).toHaveCount(0);
	await expect(page.getByTestId('app-restore')).toHaveCount(0, { timeout: 20_000 });
	// There is nothing to go back to.
	await expect(page.getByTestId('app-restored')).toHaveCount(0);
	await expect(lost).toHaveCount(0);
});
