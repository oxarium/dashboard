import { expect, test, type Page } from '@playwright/test';

// Screenshots of the password change, the project delete and the previews' webhook key, for
// design review. Run on demand: SHOTS=<dir> npx playwright test console-shots
const DIR = process.env.SHOTS;
test.skip(!DIR, 'screenshots only on demand (SHOTS=<dir>)');
test.use({ timezoneId: 'Asia/Jakarta' });

const TEXT = {
	en: {
		rotate: 'Rotate the app password',
		rotateTitle: 'Rotate the app password?',
		confirm: 'Rotate',
		del: 'Delete project'
	},
	id: {
		rotate: 'Ganti kata sandi app',
		rotateTitle: 'Ganti kata sandi app?',
		confirm: 'Ganti',
		del: 'Hapus project'
	}
} as const;

async function settle(page: Page, path: string) {
	await page.goto(path);
	await expect(page.locator('main h1').first(), path).toBeVisible({ timeout: 15_000 });
	await page.waitForLoadState('networkidle');
	await expect(page.locator('main [aria-busy="true"]:visible'), path).toHaveCount(0);
	await page.waitForTimeout(400);
}

for (const locale of ['en', 'id'] as const)
	for (const theme of ['light', 'dark'] as const)
		for (const width of [1440, 390] as const) {
			test(`console screens, ${locale} ${theme} ${width}`, async ({ page }) => {
				test.setTimeout(180_000);
				const t = TEXT[locale];
				const shot = (name: string, full = false) =>
					page.screenshot({
						path: `${DIR}/${name}-${locale}-${theme}-${width}.png`,
						fullPage: full
					});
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
				await page.goto('/w/acme/projects');
				await page.getByRole('link', { name: 'Storefront', exact: true }).first().click();
				await expect(page).toHaveURL(/\/p\/[^/]+$/);
				const project = new URL(page.url()).pathname;

				// 3. A new database password: the question, then the row's "until" line.
				await settle(page, `${project}/env/production/database/settings`);
				const app = page.getByTestId('db-login-app');
				await app.scrollIntoViewIfNeeded();
				await app.getByRole('button', { name: t.rotate }).click();
				const dialog = page.getByRole('dialog', { name: t.rotateTitle });
				await expect(dialog).toBeVisible();
				await page.waitForTimeout(300);
				await shot('3a-rotate-question');
				await dialog.getByTestId('db-rotate-question').locator('label').nth(1).click();
				await page.waitForTimeout(200);
				await shot('3b-rotate-leaked');
				await dialog.getByTestId('db-rotate-question').locator('label').nth(0).click();
				await dialog.getByTestId('db-rotate-confirm').click();
				await expect(dialog).toHaveCount(0);
				await expect(app.locator('span.text-gray-11').last()).toBeVisible();
				await page.waitForTimeout(300);
				await app.scrollIntoViewIfNeeded();
				await shot('3c-rotate-until');
				// A second change while that one runs: the leaked way is offered.
				await app.getByRole('button', { name: t.rotate }).click();
				await dialog.getByTestId('db-rotate-confirm').click();
				await expect(dialog.getByRole('alert')).toBeVisible();
				await page.waitForTimeout(200);
				await shot('3d-rotate-in-progress');
				await page.keyboard.press('Escape');

				// 4. Deleting the project names what goes with it.
				await settle(page, `${project}/settings`);
				await page.getByRole('button', { name: t.del }).click();
				const del = page.getByRole('dialog', { name: t.del });
				await expect(del).toContainText(/\d/);
				await page.waitForTimeout(300);
				await shot('4-project-delete');
				await page.keyboard.press('Escape');

				// 5. The previews' webhook key.
				await settle(page, `${project}/env/production/webhooks`);
				await shot('5-webhook-keys', true);
			});
		}
