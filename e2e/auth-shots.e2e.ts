import { expect, test, type Page } from '@playwright/test';

// Screenshots of the Auth area as it is, for design review. Run on demand:
// SHOTS=<dir> npx playwright test auth-shots
const DIR = process.env.SHOTS;
test.skip(!DIR, 'screenshots only on demand (SHOTS=<dir>)');
// The native date field follows the browser's own language, not only the page's locale.
test.use({
	locale: 'id-ID',
	timezoneId: 'Asia/Jakarta',
	// The date field draws its format in the browser's own language: on Linux Chrome reads it from
	// the environment, elsewhere from --lang.
	launchOptions: {
		args: ['--lang=id-ID'],
		env: { ...process.env, LANG: 'id_ID.UTF-8', LANGUAGE: 'id' }
	}
});

async function settle(page: Page, path: string) {
	await page.goto(path);
	await expect(page.locator('main h1').first(), path).toBeVisible({ timeout: 15_000 });
	await page.waitForLoadState('networkidle');
	await page.waitForTimeout(400);
}

for (const theme of ['light', 'dark'] as const) {
	test(`auth screens, ${theme}`, async ({ page }) => {
		test.setTimeout(180_000);
		await page.setViewportSize({ width: 1440, height: 900 });
		await page.addInitScript((theme) => {
			localStorage.setItem('theme', theme);
			localStorage.setItem('locale', 'id');
			sessionStorage.setItem('oxarium-mock-latency', '0');
		}, theme);
		await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' });
		await page.goto('/?mock=demo');
		await expect(page).toHaveURL(/\/w\/acme$/);
		await page.goto('/w/acme/projects');
		await page.getByRole('link', { name: 'Storefront', exact: true }).first().click();
		await expect(page).toHaveURL(/\/p\/[^/]+$/);
		const project = new URL(page.url()).pathname;
		// The page scrolls inside its panel: grow the window to the page's height for the shot.
		const shot = async (name: string) => {
			const height = await page.evaluate(() => {
				const main = document.querySelector('main');
				return main ? main.scrollHeight + main.getBoundingClientRect().top + 16 : innerHeight;
			});
			await page.setViewportSize({ width: 1440, height: Math.max(900, Math.ceil(height)) });
			await page.waitForTimeout(300);
			await page.screenshot({ path: `${DIR}/auth-${name}-${theme}.png` });
			await page.setViewportSize({ width: 1440, height: 900 });
		};

		await settle(page, `${project}/auth`);
		await shot('1-users');
		const user = page.locator('main a[href*="/auth/users/"]').first();
		if ((await user.count()) > 0) {
			await settle(page, (await user.getAttribute('href'))!);
			await shot('2-user');
		}
		await settle(page, `${project}/auth/sign-up`);
		await shot('3-sign-up');
		await settle(page, `${project}/auth/sign-in`);
		await shot('3-sign-in');
		await settle(page, `${project}/auth/attributes`);
		await shot('4-attributes');
		await settle(page, `${project}/env/production/webhooks`);
		await shot('5-webhooks');
		await settle(page, '/w/acme/sign-in');
		await shot('6-workspace-sign-in');
		await settle(page, '/w/acme/users');
		await shot('7-people');
		// Someone with accounts in more than one project.
		const shared = page
			.getByRole('row')
			.filter({ has: page.getByTestId('person-projects').filter({ hasText: ',' }) })
			.getByRole('link')
			.first();
		if ((await shared.count()) > 0) {
			await settle(page, (await shared.getAttribute('href'))!);
			await shot('8-person');
		}
	});
}
