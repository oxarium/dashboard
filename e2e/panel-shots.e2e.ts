import { expect, test } from '@playwright/test';
import { open } from './screens';

const DIR = process.env.SHOTS!;
for (const width of [1280, 1440, 1680]) {
	test(`panel ${width}`, async ({ page }) => {
		test.setTimeout(120_000);
		await page.setViewportSize({ width, height: 900 });
		const { workspace, project } = await open(page, 'light', 'en');
		const pages: [string, string][] = [
			['today', project],
			['alerts', `${workspace}/alerts`],
			['channels', `${workspace}/alerts/channels`],
			['deployments', `${project}/env/production/compute/deployments`],
			['payments', `${project}/billing/payments`],
			['tables', `${project}/env/production/database/tables`],
			['sign-in', `${workspace}/sign-in`],
			['status', '/servers/status']
		];
		for (const [name, path] of pages) {
			await page.goto(path);
			const row = page.locator('main [data-row]:visible').first();
			try {
				await expect(row).toBeVisible({ timeout: 6000 });
				await row.click();
				await expect(page.locator('.inspector')).toBeVisible({ timeout: 6000 });
			} catch {
				console.log(`${name}: no panel`);
			}
			await page.waitForTimeout(500);
			const wide = await page.evaluate(() => {
				const out: string[] = [];
				const body = document.querySelector('.shell-body')!.getBoundingClientRect();
				for (const el of document.querySelectorAll('main *')) {
					const box = el.getBoundingClientRect();
					if (box.width > 0 && box.right > body.right + 1 && !el.closest('[data-slot=table-container], .overflow-x-auto, .overflow-auto'))
						out.push(`${el.tagName.toLowerCase()}.${String(el.className).slice(0, 60)}`);
				}
				return out.slice(0, 5);
			});
			console.log(`${width} ${name}: over the edge ${JSON.stringify(wide)}`);
			await page.screenshot({ path: `${DIR}/panel-${name}-${width}.png` });
		}
	});
}
