import { expect, test } from '@playwright/test';
import { open } from './screens';

// Screenshots of the analytics v2 sections for the report (order 33). Run on demand:
// SHOTS=<dir> npx playwright test analytics-v2-shots
const DIR = process.env.SHOTS;
test.skip(!DIR, 'screenshots only on demand (SHOTS=<dir>)');

for (const theme of ['light', 'dark'] as const) {
	test(`analytics v2 screens, ${theme}`, async ({ page }) => {
		test.setTimeout(180_000);
		await page.setViewportSize({ width: 1440, height: 1000 });
		const { project } = await open(page, theme, 'en');
		const shot = async (name: string) => {
			await page.waitForTimeout(400);
			await page.screenshot({ path: `${DIR}/${name}-${theme}.png`, fullPage: true });
		};
		await page.goto(`${project}/analytics`);
		await expect(page.getByTestId('analytics-totals')).toBeVisible();
		await shot('1-overview');
		await page.goto(`${project}/analytics/realtime`);
		await expect(page.getByTestId('analytics-realtime')).toBeVisible();
		await shot('2-realtime');
		await page.goto(`${project}/analytics/explore`);
		await expect(page.getByTestId('explore-rows')).toBeVisible();
		await shot('3-explore');
		await page.goto(`${project}/analytics/funnels`);
		await page.getByRole('button', { name: 'Show funnel' }).click();
		await expect(page.getByTestId('funnel-steps')).toBeVisible();
		await shot('4-funnels');
		await page.goto(`${project}/analytics/retention`);
		await page.getByRole('button', { name: 'Show retention' }).click();
		await expect(page.getByTestId('retention-grid')).toBeVisible();
		await shot('5-retention');
		await page.goto(`${project}/analytics/paths`);
		await page.getByRole('button', { name: 'Show paths' }).click();
		await expect(page.getByTestId('paths-sankey')).toBeVisible();
		await shot('6-paths');
		await page.goto(`${project}/analytics/sql`);
		await page.getByRole('button', { name: 'Run' }).click();
		await expect(page.getByTestId('sql-summary')).toBeVisible();
		await shot('7-sql');
		await page.goto('/servers/analytics');
		await expect(page.getByTestId('analytics-shards')).toBeVisible();
		await shot('8-shards');
	});
}
