import { expect, test, type Page } from '@playwright/test';

// Pictures of an import's report, for a look at its design: SHOTS=<dir> npx playwright test imports-shots
const DIR = process.env.SHOTS;
test.skip(!DIR, 'screenshots only on demand (SHOTS=<dir>)');

async function start(page: Page, project: string, db: string) {
	await page.goto(`${project}/imports`);
	await page
		.locator('input[type="password"]')
		.first()
		.fill(`postgresql://postgres:x-1234567@db.abcd.supabase.co:5432/${db}?sslmode=require`);
	await page.locator('main form button[type="submit"]').first().click();
	await expect(page).toHaveURL(/\/imports\/[0-9a-f-]+$/);
	await expect(page.locator('main details').first()).toBeVisible({ timeout: 15_000 });
	await page.waitForTimeout(1500);
}

for (const [theme, locale] of [
	['light', 'en'],
	['dark', 'id']
] as const) {
	test(`the report, ${theme}`, async ({ page }) => {
		test.setTimeout(120_000);
		await page.addInitScript(
			([theme, locale]) => {
				localStorage.setItem('theme', theme);
				localStorage.setItem('locale', locale);
				sessionStorage.setItem('oxarium-mock-latency', '0');
			},
			[theme, locale]
		);
		await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' });
		await page.goto('/?mock=demo');
		await expect(page).toHaveURL(/\/w\/acme$/);
		for (const [db, name] of [
			['postgres', 'Billing API'],
			['api_off', 'Storefront']
		]) {
			await page.setViewportSize({ width: 1440, height: 900 });
			await page.goto('/w/acme/projects');
			await page.getByRole('link', { name, exact: true }).first().click();
			await expect(page).toHaveURL(/\/p\/[^/]+$/);
			await start(page, new URL(page.url()).pathname, db);
			for (const width of [1440, 390]) {
				await page.setViewportSize({ width, height: 900 });
				const height = await page.evaluate(() => {
					const main = document.querySelector('main')!;
					return main.scrollHeight + main.getBoundingClientRect().top + 16;
				});
				await page.setViewportSize({ width, height: Math.max(900, Math.ceil(height)) });
				await page.waitForTimeout(400);
				await page.screenshot({ path: `${DIR}/import-${db}-${theme}-${width}.png` });
			}
		}
	});
}
