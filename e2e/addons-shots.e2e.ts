import { expect, test, type Page } from '@playwright/test';

// Screenshots of the add-ons: what can be added, adding one, those that are there, the page of one
// with its variables and backups, and the store's page of what has no page of its own. For design
// review. Run on demand: SHOTS=<dir> npx playwright test addons-shots
const DIR = process.env.SHOTS;
test.skip(!DIR, 'screenshots only on demand (SHOTS=<dir>)');
test.use({ timezoneId: 'Asia/Jakarta' });

const TEXT = {
	en: { add: 'Add', rename: 'Rename', remove: 'Remove', running: 'Running' },
	id: { add: 'Tambah', rename: 'Ganti nama', remove: 'Hapus', running: 'Berjalan' }
} as const;

// Each width in each language and by day and by night, in four runs instead of eight.
const RUNS = [
	['en', 'light', 1440],
	['id', 'dark', 1440],
	['id', 'light', 390],
	['en', 'dark', 390]
] as const;

async function settle(page: Page, path: string) {
	await page.goto(path);
	await expect(page.locator('main h1').first(), path).toBeVisible({ timeout: 15_000 });
	await page.waitForLoadState('networkidle');
	await expect(page.locator('main [aria-busy="true"]:visible'), path).toHaveCount(0);
	await page.waitForTimeout(400);
}

for (const [locale, theme, width] of RUNS) {
	test(`add-ons, ${locale} ${theme} ${width}`, async ({ page }) => {
		test.setTimeout(150_000);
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
		const shot = (name: string, full = true) =>
			page.screenshot({
				path: `${DIR}/addons-${name}-${locale}-${theme}-${width}.png`,
				fullPage: full
			});
		const dialog = page.getByRole('dialog');
		const added = page.getByTestId('addons');

		await settle(page, '/w/acme/apps/redis');
		await shot('0-store', false);

		await page.goto('/w/acme/projects');
		await page.getByRole('link', { name: 'Storefront', exact: true }).first().click();
		await page.waitForURL(/\/p\/[^/]+$/);
		const environment = `${new URL(page.url()).pathname}/env/production`;
		const services = `${environment}/compute/services`;
		await settle(page, services);
		await shot('1-nothing-yet');

		// One variable, then one with several.
		await page.getByTestId('apps').getByRole('button', { name: 'Redis', exact: true }).click();
		await expect(dialog.locator('form')).toBeVisible();
		await page.waitForTimeout(300);
		await shot('2-add-redis', false);
		await dialog.locator('button[type="submit"]').click();
		await expect(added).toBeVisible();
		await shot('3-starting');
		await added.locator('xpath=ancestor::section[1]').getByRole('button', { name: t.add }).click();
		await expect(dialog.getByTestId('apps')).toBeVisible();
		await page.waitForTimeout(300);
		await shot('4-pick', false);
		await dialog.getByRole('button', { name: 'MySQL', exact: true }).click();
		await expect(dialog.locator('form')).toBeVisible();
		await dialog.getByTestId('app-more').locator('summary').click();
		await page.waitForTimeout(300);
		await shot('5-add-mysql', false);
		await dialog.locator('button[type="submit"]').click();
		await expect(dialog).toHaveCount(0);
		await expect(added.getByText(t.running)).toHaveCount(2, { timeout: 30_000 });
		await shot('6-list');

		await settle(page, `${services}/mysql`);
		await shot('7-page');
		await page.getByRole('button', { name: t.rename }).click();
		await expect(dialog).toBeVisible();
		await page.waitForTimeout(300);
		await shot('8-rename', false);
		await page.keyboard.press('Escape');
		await page.getByRole('button', { name: t.remove }).click();
		await expect(dialog).toBeVisible();
		await page.waitForTimeout(300);
		await shot('9-remove', false);
		await dialog.locator('input').fill('mysql');
		await dialog.locator('button[type="submit"]').click();
		await expect(page.getByTestId('addon-removed')).toBeVisible();
		await page.waitForTimeout(300);
		await shot('10-removed');

		await settle(page, `${services}/redis`);
		await shot('11-page');
		await settle(page, `${services}/redis/backups`);
		await shot('12-backups');
		await settle(page, `${environment}/variables`);
		await shot('13-variables');
		await settle(page, `${environment}/compute`);
		await shot('14-overview');
	});
}
