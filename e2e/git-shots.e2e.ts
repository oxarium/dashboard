import { expect, test, type Page } from '@playwright/test';

// Screenshots of a project from a repository: the dialog, the key, the first build, one that failed,
// the webhook, the settings of the link, and what a project needs beside its code. For design review.
// Run on demand:
// SHOTS=<dir> npx playwright test git-shots
const DIR = process.env.SHOTS;
test.skip(!DIR, 'screenshots only on demand (SHOTS=<dir>)');
test.use({ timezoneId: 'Asia/Jakarta' });

const TEXT = {
	en: {
		address: 'Address',
		app: 'GitHub App',
		token: 'Token',
		variables: 'Variables',
		retry: 'Try again',
		useKey: 'It is private: use a key',
		setUp: 'Set up',
		settings: 'Settings',
		newSecret: 'New secret',
		live: 'Live'
	},
	id: {
		address: 'Alamat',
		app: 'GitHub App',
		token: 'Token',
		variables: 'Variabel',
		retry: 'Coba lagi',
		useKey: 'Ini privat: pakai kunci',
		setUp: 'Siapkan',
		settings: 'Pengaturan',
		newSecret: 'Rahasia baru',
		live: 'Aktif'
	}
} as const;

// Each width in each language and by day and by night, in four runs instead of eight.
const RUNS = [
	['en', 'light', 1440],
	['id', 'dark', 1440],
	['id', 'light', 390],
	['en', 'dark', 390]
] as const;

/**
 * The demo in one language, by day or by night, at one width: a picture of it, and a new project from
 * a repository's address. Answers the project's page.
 */
async function open(page: Page, [locale, theme, width]: (typeof RUNS)[number], prefix: string) {
	const t = TEXT[locale];
	await page.setViewportSize({ width, height: 900 });
	await page.addInitScript(
		([theme, locale]) => {
			localStorage.setItem('theme', theme);
			localStorage.setItem('locale', locale);
			sessionStorage.setItem('oxarium-mock-latency', '0');
		},
		[theme, locale] as const
	);
	await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' });
	await page.goto('/?mock=demo');
	await expect(page).toHaveURL(/\/w\/acme$/);
	const shot = async (name: string, full = true) => {
		await page.waitForTimeout(300);
		await page.screenshot({
			path: `${DIR}/${prefix}-${name}-${locale}-${theme}-${width}.png`,
			fullPage: full
		});
	};
	const dialog = page.getByRole('dialog');
	async function deploy(url: string, variables = '', name = '') {
		await page.goto('/w/acme/projects');
		await page.locator('main button').first().click();
		await dialog.getByText(t.address, { exact: true }).click();
		await dialog.locator('#project-address').fill(url);
		if (name) await dialog.locator('#project-name').fill(name);
		if (variables) {
			await dialog.getByText(t.variables, { exact: true }).click();
			await dialog.locator('textarea').fill(variables);
		}
		await dialog.locator('button[type="submit"]').click();
		await page.waitForURL(/\/p\/[^/]+$/);
		return new URL(page.url()).pathname;
	}
	return { t, shot, dialog, deploy };
}

for (const run of RUNS) {
	const [locale, theme, width] = run;
	test(`from a repository, ${locale} ${theme} ${width}`, async ({ page }) => {
		test.setTimeout(180_000);
		const { t, shot, dialog } = await open(page, run, 'git');
		const submit = dialog.locator('button[type="submit"]');
		const address = dialog.locator('#project-address');
		async function begin(page: Page, url: string) {
			await page.goto('/w/acme/projects');
			await page.locator('main button').first().click();
			await dialog.getByText(t.address, { exact: true }).click();
			await address.fill(url);
		}

		await page.goto('/w/acme/projects');
		await page.locator('main button').first().click();
		await expect(dialog.getByText('acme-id/checkout')).toBeVisible();
		await shot('0-github', false);
		await dialog.getByText(t.address, { exact: true }).click();
		await submit.click();
		await shot('1-required', false);
		await address.fill('https://gitlab.com/acme/landing');
		await dialog.getByText(t.token, { exact: true }).click();
		await dialog.getByText(t.variables, { exact: true }).click();
		await dialog.locator('textarea').fill('API_URL=https://api.example.com\nAPI_KEY=4f2a91');
		await shot('2-filled', false);

		// A server that is too small for it.
		await page.evaluate(() => sessionStorage.setItem('oxarium-mock-git', 'too_small'));
		await page.goto('/w/acme/projects');
		await page.locator('main button').first().click();
		await expect(dialog.locator('#project-start-why')).toBeVisible();
		await shot('12-too-small', false);
		await page.evaluate(() => sessionStorage.removeItem('oxarium-mock-git'));

		// A public one: built and live.
		await begin(page, 'https://gitlab.com/acme/landing');
		await submit.click();
		await expect(page.getByTestId('first-build-log')).toBeVisible();
		await page.waitForTimeout(9_000);
		await shot('3-building');
		await expect(page.getByTestId('today-deploy')).toBeVisible({ timeout: 40_000 });
		await shot('4-live');
		await page.getByTestId('git-push').getByRole('button', { name: t.setUp }).click();
		await expect(dialog.getByTestId('webhook-secret')).toBeVisible();
		await shot('5-webhook', false);

		// A private one: refused, then with a key.
		await begin(page, 'https://github.com/acme/private-shop');
		await submit.click();
		await expect(page.getByRole('button', { name: t.useKey })).toBeVisible({ timeout: 20_000 });
		await shot('6-refused');
		await page.getByRole('button', { name: t.useKey }).click();
		await expect(page.getByTestId('deploy-key')).toBeVisible();
		await shot('7-refused-key');
		await begin(page, 'git@git.example.com:acme/private-site.git');
		await submit.click();
		await expect(page.getByTestId('deploy-key')).toBeVisible();
		await shot('8-key');

		// Several apps in one repository: on the project's page, and beside the list of deployments.
		await begin(page, 'https://github.com/acme/monorepo');
		await submit.click();
		await expect(page.getByTestId('choose-apps')).toBeVisible({ timeout: 20_000 });
		await shot('13-several');
		await page.goto(`${new URL(page.url()).pathname}/env/production/compute/deployments`);
		await page.locator('ul.rows a[data-row]').first().click();
		await expect(page.getByTestId('choose-apps')).toBeVisible();
		await shot('14-several-deployment', false);
		await page.getByRole('button', { name: 'Deploy', exact: true }).last().click();
		await expect(page.getByTestId('choose-apps')).toHaveCount(0);
		await page.goto(page.url().replace(/deployments.*/, 'services'));
		await expect(page.getByTestId('app-found').first()).toBeVisible({ timeout: 40_000 });
		await shot('15-several-left', false);

		// One whose pushes deploy: its settings, and the dialog that changes them.
		await page.goto('/w/acme/projects');
		await page.getByRole('link', { name: 'Search', exact: true }).first().click();
		await page.waitForURL(/\/p\/[^/]+$/);
		await page.goto(`${new URL(page.url()).pathname}/settings`);
		await expect(page.getByTestId('git-push')).toBeVisible();
		await page.waitForLoadState('networkidle');
		await shot('9-settings');
		await page.getByTestId('git-push').getByRole('button', { name: t.newSecret }).click();
		await expect(page.getByRole('alertdialog')).toBeVisible();
		await shot('10-new-secret', false);
	});

	test(`a compose file in a repository, ${locale} ${theme} ${width}`, async ({ page }) => {
		test.setTimeout(300_000);
		page.setDefaultTimeout(30_000);
		const { shot, deploy } = await open(page, run, 'file');
		const choice = page.getByTestId('choose-apps');
		const start = page.getByRole('button', { name: 'Deploy', exact: true });

		// Everything in it or some of the apps, on the project's page and beside the deployments.
		const voting = await deploy('https://github.com/acme/voting-app');
		await expect(page.getByTestId('file-questions').locator('details')).toBeVisible({
			timeout: 40_000
		});
		await shot('0-choice');
		await page.getByTestId('file-questions').locator('summary').click();
		await shot('1-differently');
		await choice.getByRole('radio').last().click();
		await shot('2-some');
		await page.goto(`${voting}/env/production/compute/deployments`);
		await page.locator('ul.rows a[data-row]').first().click();
		await expect(page.getByTestId('file-questions').locator('details')).toBeVisible();
		await shot('3-deployment', false);
		await page.goto(voting);
		await expect(page.getByTestId('file-questions').locator('details')).toBeVisible();
		await start.click();
		await expect(page.getByTestId('first-build-log')).toContainText('worker', { timeout: 30_000 });
		await shot('4-building');
		await expect(page.getByTestId('app-installing')).toBeVisible({ timeout: 40_000 });
		await shot('5-starting');
		await expect(page.getByTestId('app-card')).toBeVisible({ timeout: 90_000 });
		await shot('6-live');
		await page.goto(`${voting}/env/production/compute/deployments`);
		await page.locator('ul.rows a[data-row]').first().click();
		await expect(page.getByRole('complementary').last()).toBeVisible();
		await shot('7-live-deployment', false);

		// What it asks, and what it may not have.
		await deploy('https://github.com/acme/full-stack');
		await expect(page.getByTestId('file-questions').locator('input').first()).toBeVisible({
			timeout: 40_000
		});
		await shot('8-asks');
		await start.click();
		await page.getByTestId('app-more').locator('summary').click();
		await shot('9-required');
		// What runs before a service has failed: the same form has it again.
		const file = page.getByTestId('file-questions');
		await file.locator('input[type="text"], input[type="email"]').first().fill('rani@example.com');
		await file.locator('input[type="password"]').first().fill('correct horse');
		await file.locator('input[maxlength="500"]').fill('exit 1');
		await start.click();
		await expect(page.getByTestId('app-installing')).toBeVisible({ timeout: 40_000 });
		await expect(page.getByRole('alert')).toBeVisible({ timeout: 60_000 });
		await expect(file.locator('input[maxlength="500"]')).toBeVisible();
		await shot('11-command-failed');
		await deploy('https://github.com/acme/homelab');
		await expect(page.getByTestId('app-errors')).toBeVisible({ timeout: 40_000 });
		await shot('10-refused');
	});

	test(`what a project needs, ${locale} ${theme} ${width}`, async ({ page }) => {
		test.setTimeout(240_000);
		page.setDefaultTimeout(30_000);
		const { shot, dialog, deploy } = await open(page, run, 'needs');
		const project = await deploy('https://gitlab.com/acme/laravel-shop');
		await expect(page.getByTestId('today-suggested')).toBeVisible({ timeout: 40_000 });
		await expect(page.getByTestId('addon-wanted')).toBeVisible();
		await shot('0-live');
		await page.goto(`${project}/env/production/compute/deployments`);
		await page.locator('ul.rows a[data-row]').first().click();
		await expect(page.getByTestId('deployment-made')).toBeVisible();
		await shot('1-deployment', false);
		await page.goto(`${project}/env/production/variables`);
		await expect(page.getByTestId('variables-suggested')).toBeVisible();
		await shot('2-variables');
		await page.getByTestId('variables-suggested').getByRole('button').first().click();
		await expect(dialog.getByRole('checkbox')).toBeVisible();
		await shot('3-suggested', false);
		await page.goto(`${project}/env/production/compute/services`);
		await expect(page.getByTestId('addon-wanted')).toBeVisible();
		await page.waitForLoadState('networkidle');
		await shot('4-services');
		// Redis under the names that its code reads.
		await page.getByTestId('addon-wanted').getByRole('button').click();
		await expect(dialog.getByText('REDIS_HOST')).toBeVisible();
		await shot('9-add', false);
		await dialog.locator('button[type="submit"]').click();
		await expect(dialog).toHaveCount(0);
		await page.goto(`${project}/env/production/compute/services/redis`);
		const given = page.getByTestId('addon-variables');
		await expect(given).toContainText('REDIS_HOST');
		await shot('10-names');
		await page.locator('section').filter({ has: given }).last().getByRole('button').first().click();
		await expect(page.getByTestId('addon-names')).toBeVisible();
		await shot('11-rename', false);

		await deploy('https://gitlab.com/acme/checkout', 'STRIPE_SECRET_KEY=sk_test_1', 'Tickets');
		await expect(page.getByTestId('missing-unseen')).toBeVisible({ timeout: 40_000 });
		await shot('5-unseen');
		const mailer = await deploy('https://gitlab.com/acme/mailer');
		await expect(page.getByTestId('missing-unset')).toBeVisible({ timeout: 40_000 });
		await page.getByTestId('missing-unset').locator('input').last().fill('re_4f2a91');
		await shot('6-unset');
		await page.goto(`${mailer}/env/production/compute/deployments`);
		await page.locator('ul.rows a[data-row]').first().click();
		await expect(page.getByTestId('missing-unset')).toBeVisible();
		await shot('7-unset-deployment', false);
	});

	test(`a service that goes, ${locale} ${theme} ${width}`, async ({ page }) => {
		const { shot, dialog } = await open(page, run, 'goes');
		await page.goto('/w/acme/projects');
		await page.getByRole('link', { name: 'Storefront' }).first().click();
		await page.waitForURL(/\/p\/[^/]+$/);
		await page.goto(`${new URL(page.url()).pathname}/env/production/compute/services`);
		const worker = page.locator('ul.rows > li').filter({ hasText: 'worker' });
		await worker.locator('button[aria-haspopup="menu"]').click();
		await expect(page.getByRole('menu')).toBeVisible();
		await shot('0-menu', false);
		await page.getByRole('menuitem').last().click();
		await expect(dialog).toBeVisible();
		await shot('1-dialog', false);
		await dialog.getByRole('textbox').fill('worker');
		await dialog.locator('button[type="submit"]').click();
		await expect(worker).toHaveCount(0);
		await shot('2-gone', false);
	});

	test(`the disks of a project, ${locale} ${theme} ${width}`, async ({ page }) => {
		test.setTimeout(420_000);
		page.setDefaultTimeout(30_000);
		const { t, shot, dialog, deploy } = await open(page, run, 'disks');
		const inside = await deploy('https://gitlab.com/acme/sqlite-inside');
		const beside = page.getByTestId('file-beside');
		await expect(beside).toBeVisible({ timeout: 40_000 });
		await shot('0-beside');
		await beside.getByRole('button').click();
		const settings = page.getByTestId('definition-disks');
		await settings.getByRole('button').click();
		await settings.locator('input').first().fill('/data');
		await settings.getByRole('button').last().click();
		await settings.locator('input').last().fill('/etc');
		await dialog.locator('button[type="submit"]').click();
		await expect(settings.locator('p.text-danger-text')).toBeVisible();
		await shot('1-settings', false);
		await page.goto(`${inside}/env/production/compute/deployments`);
		await page.locator('ul.rows a[data-row]').first().click();
		await expect(beside).toBeVisible();
		await shot('2-beside-deployment', false);
		const notes = await deploy('https://gitlab.com/acme/sqlite-notes');
		await expect(page.getByTestId('today-deploy')).toBeVisible({ timeout: 40_000 });
		await page.goto(`${notes}/env/production/compute/services`);
		await expect(page.getByTestId('disks')).toBeVisible();
		await shot('3-services');
		await page.goto(`${notes}/env/production/compute/deployments`);
		await page.locator('ul.rows a[data-row]').first().click();
		await expect(page.getByTestId('deployment-made')).toBeVisible();
		await shot('4-made', false);
		// A file that came later, kept with one step; then the disk is taken out of the settings.
		const later = await deploy('https://gitlab.com/acme/sqlite-later');
		const list = page.locator('ul.rows a[data-row]');
		const services = `${later}/env/production/compute/services`;
		const again = async (rows: number) => {
			await page.goto(services);
			await page
				.locator('header button, .page button')
				.filter({ hasText: 'Deploy' })
				.first()
				.click();
			await dialog.locator('button[type="submit"]').click();
			await expect(list).toHaveCount(rows);
			await page.goto(later);
		};
		await expect(page.getByTestId('today-deploy')).toBeVisible({ timeout: 40_000 });
		await again(2);
		await expect(beside).toBeVisible({ timeout: 40_000 });
		await beside.getByRole('button').click();
		await expect(page.getByRole('alertdialog')).toBeVisible();
		await shot('7-keep', false);
		await page.getByRole('alertdialog').getByRole('button').last().click();
		await expect(list).toHaveCount(3);
		const newest = page
			.locator('ul.rows > li')
			.filter({ has: page.locator('a[data-row]') })
			.first();
		await expect(newest).toContainText(t.live, { timeout: 40_000 });
		await page.goto(services);
		await expect(page.getByTestId('disks')).toBeVisible({ timeout: 40_000 });
		await page.locator('ul.rows button[aria-haspopup="menu"]').first().click();
		await page.getByRole('menuitem').filter({ hasText: t.settings }).click();
		await settings.getByRole('button').first().click();
		await dialog.locator('button[type="submit"]').click();
		await expect(dialog).toHaveCount(0);
		await again(4);
		await page.goto(services);
		const gone = page.getByTestId('disks').getByRole('button');
		await expect(gone).toBeVisible({ timeout: 40_000 });
		await shot('8-unused');
		await gone.click();
		await expect(dialog).toBeVisible();
		await shot('9-delete', false);

		await page.evaluate(() => sessionStorage.setItem('oxarium-mock-app-disks-lost', '1'));
		await page.goto(`${notes}/env/production/compute/services`);
		await expect(page.getByTestId('app-disks-lost')).toBeVisible();
		await shot('5-lost');
		await page.goto(`${notes}/backups`);
		await expect(page.getByTestId('app-backup-facts')).toBeVisible();
		await shot('6-backups');
	});
}
