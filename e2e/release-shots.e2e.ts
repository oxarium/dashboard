import { expect, test, type Page } from '@playwright/test';

// Screenshots of a newer release (each state of its card, and its line under "Needs you"), for
// design review. Run on demand: SHOTS=<dir> npx playwright test release-shots
const DIR = process.env.SHOTS;
test.skip(!DIR, 'screenshots only on demand (SHOTS=<dir>)');
test.use({ timezoneId: 'Asia/Jakarta' });

async function settle(page: Page, path: string) {
	await page.goto(path);
	await expect(page.locator('main h1').first(), path).toBeVisible({ timeout: 15_000 });
	await page.waitForLoadState('networkidle');
	await expect(page.locator('main [aria-busy="true"]:visible'), path).toHaveCount(0);
	await page.waitForTimeout(400);
}

const scenario = (page: Page, name: string) =>
	page.evaluate((name) => sessionStorage.setItem('oxarium-mock-release', name), name);

for (const locale of ['en', 'id'] as const)
	for (const theme of ['light', 'dark'] as const)
		for (const width of [1440, 390] as const) {
			test(`a newer release, ${locale} ${theme} ${width}`, async ({ page }) => {
				test.setTimeout(120_000);
				const shot = (name: string) =>
					page.screenshot({ path: `${DIR}/release-${name}-${locale}-${theme}-${width}.png` });
				await page.setViewportSize({ width, height: 900 });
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

				// Where whoever runs the server hears of it.
				await scenario(page, 'newer');
				await settle(page, '/w/acme/projects');
				await page.getByRole('link', { name: 'Storefront', exact: true }).first().click();
				await expect(page).toHaveURL(/\/p\/[^/]+$/);
				await settle(page, new URL(page.url()).pathname);
				await expect(page.getByTestId('today-release')).toBeVisible();
				await shot('1-today');

				// Its card: nothing to do, a newer one, one that this server cannot install by itself.
				for (const [name, state] of [
					['done', '2-newest'],
					['newer', '3-newer'],
					['manual', '4-by-hand']
				] as const) {
					await scenario(page, name);
					await settle(page, '/servers/installation');
					await expect(page.getByTestId('release')).toBeVisible();
					await shot(state);
				}

				// While the server installs it, and when it went back to the old one.
				await scenario(page, 'broken');
				await settle(page, '/servers/installation');
				const news = page.getByTestId('release-news');
				await news.getByRole('button').click();
				await expect(news.getByRole('button')).toHaveCount(0);
				await page.waitForTimeout(300);
				await shot('5-running');
				await expect(news.locator('code')).toBeVisible({ timeout: 30_000 });
				await page.waitForTimeout(300);
				await shot('6-failed');
			});
		}
