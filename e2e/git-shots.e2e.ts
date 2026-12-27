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
		newSecret: 'New secret'
	},
	id: {
		address: 'Alamat',
		app: 'GitHub App',
		token: 'Token',
		variables: 'Variabel',
		retry: 'Coba lagi',
		useKey: 'Ini privat: pakai kunci',
		setUp: 'Siapkan',
		newSecret: 'Rahasia baru'
	}
} as const;

// Each width in each language and by day and by night, in four runs instead of eight.
const RUNS = [
	['en', 'light', 1440],
	['id', 'dark', 1440],
	['id', 'light', 390],
	['en', 'dark', 390]
] as const;

for (const [locale, theme, width] of RUNS) {
	test(`from a repository, ${locale} ${theme} ${width}`, async ({ page }) => {
		test.setTimeout(180_000);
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
				path: `${DIR}/git-${name}-${locale}-${theme}-${width}.png`,
				fullPage: full
			});
		};
		const dialog = page.getByRole('dialog');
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

	test(`what a project needs, ${locale} ${theme} ${width}`, async ({ page }) => {
		test.setTimeout(240_000);
		page.setDefaultTimeout(30_000);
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
				path: `${DIR}/needs-${name}-${locale}-${theme}-${width}.png`,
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
		await deploy('https://gitlab.com/acme/sqlite-notes');
		await expect(page.getByTestId('today-disk')).toBeVisible({ timeout: 40_000 });
		await shot('8-disk');
	});
}
