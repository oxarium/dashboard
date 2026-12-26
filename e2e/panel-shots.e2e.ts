import { expect, test, type Page } from '@playwright/test';
import { open } from './screens';

const DIR = process.env.SHOTS!;
const last = async (page: Page) => page.locator('main [data-row]:visible').last().click();
for (const width of [1280, 1440, 1680]) {
	test(`panel ${width}`, async ({ page }) => {
		test.setTimeout(120_000);
		await page.setViewportSize({ width, height: 900 });
		const { workspace, project } = await open(page, 'light', 'en');
		const pages: [string, string, (page: Page) => Promise<void>][] = [
			['today', project, last],
			[
				'tables',
				`${project}/env/production/database/tables`,
				async (page) => {
					await page.getByRole('button', { name: /^orders(\s|$)/ }).click();
					const grid = page.getByRole('grid', { name: 'public.orders' });
					await expect(grid).toBeVisible();
					await grid.focus();
					await page.keyboard.press('Enter');
				}
			],
			['sign-in', `${workspace}/sign-in?open=sign-in-state`, async () => {}],
			['status', '/servers/status', last]
		];
		for (const [name, path, show] of pages) {
			await page.goto(path);
			await page.waitForLoadState('networkidle');
			try {
				await show(page);
				await expect(page.locator('.inspector')).toBeVisible({ timeout: 6000 });
			} catch (error) {
				console.log(`${name}: no panel ${String(error).slice(0, 200)}`);
			}
			await page.waitForTimeout(500);
			await page.screenshot({ path: `${DIR}/more-${name}-${width}.png` });
		}
	});
}
