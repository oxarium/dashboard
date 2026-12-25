import { expect, test, type Page } from '@playwright/test';
import { open } from './screens';

// Screenshots of a server that was just installed, without any storage (`OXARIUM_S3=off`):
// the database's backups, overview and settings, Today, the logs, the deploy dialog, the operators'
// database page, the installation page, empty states with an action, the workspace's pages and
// the token form from the first deploy's card, for design review.
// Run on demand: SHOTS=<dir> npx playwright test no-bucket-shots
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

for (const theme of ['light', 'dark'] as const)
	for (const width of [1440, 390] as const) {
		test(`a server without a bucket, ${theme} ${width}`, async ({ page }) => {
			test.setTimeout(240_000);
			// The page scrolls inside its panel: grow the window to the page's height for the shot.
			const shot = async (name: string, whole = true) => {
				if (whole) {
					const height = await page.evaluate(() => {
						const main = document.querySelector('main');
						return main ? main.scrollHeight + main.getBoundingClientRect().top + 16 : innerHeight;
					});
					await page.setViewportSize({ width, height: Math.max(900, Math.ceil(height)) });
					await page.waitForTimeout(300);
				}
				await page.screenshot({ path: `${DIR}/no-bucket-${name}-${theme}-${width}.png` });
				if (whole) await page.setViewportSize({ width, height: 900 });
			};
			await page.setViewportSize({ width, height: 900 });
			await page.addInitScript(() => sessionStorage.setItem('oxarium-mock-backup', 'off'));
			const { project } = await open(page, theme, 'en', 'installed');
			const database = `${project}/env/production/database`;

			await settle(page, `${database}/backups`);
			await expect(
				page.getByText('Backups are off. This server has no storage for them yet.')
			).toBeVisible();
			await expect(page.getByRole('button', { name: 'Back up now' })).toHaveCount(0);
			await expect(page.getByRole('button', { name: 'Restore' })).toHaveCount(0);
			await shot('1-backups');

			await settle(page, database);
			await shot('2-database-overview');
			await settle(page, `${database}/settings`);
			await expect(page.getByRole('button', { name: 'Pause database' })).toHaveCount(0);
			await shot('3-database-settings');

			await settle(page, project);
			// Nothing deployed: the three lines from no oxa to a deployment.
			await expect(page.getByTestId('first-deploy-install')).toContainText('install.sh | sh');
			await expect(page.getByTestId('first-deploy-login')).toContainText('oxa login --api-url ');
			await expect(page.getByTestId('first-deploy-deploy')).toContainText(
				'&& oxa deploy --env production'
			);
			await shot('4-today');

			await settle(page, `${project}/env/production/compute/logs`);
			await expect(
				page.getByText('Logs are off. This server has no storage for them yet.')
			).toBeVisible();
			await shot('5-logs');

			await settle(page, `${project}/env/production/compute`);
			await page.getByRole('button', { name: 'Deploy', exact: true }).first().click();
			await expect(page.getByRole('dialog')).toBeVisible();
			await page.waitForTimeout(300);
			await shot('6-deploy-dialog', false);
			await page.keyboard.press('Escape');

			// Empty states with an action: the action stands at the end of the row.
			await settle(page, `${project}/auth`);
			await shot('10-auth-sign-in-off');
			await settle(page, `${project}/billing`);
			await shot('11-billing-sign-in-first');

			// The workspace: its first steps, its sign-in while off, its settings and its tokens.
			const workspace = project.split('/p/')[0];
			await settle(page, workspace);
			await shot('12-workspace');
			await settle(page, `${workspace}/sign-in`);
			await shot('13-workspace-sign-in-off');
			await settle(page, `${workspace}/settings`);
			await shot('14-workspace-settings');
			await settle(page, `${workspace}/tokens`);
			await expect(page.getByTestId('api-login')).toContainText('oxa login --api-url ');
			await shot('15-tokens');
			// The first deploy's card opens the form ready for deploying; then the token and its line.
			await settle(page, `${workspace}/tokens?deploy=1`);
			const sheet = page.getByRole('dialog');
			await expect(sheet.getByLabel('Name')).toHaveValue('oxa');
			await expect(sheet.getByRole('checkbox', { name: 'Deployments: Change' })).toBeChecked();
			// Each row draws its own line, over the grid's whole width.
			const grid = await sheet.getByTestId('token-scope-grid').boundingBox();
			for (const row of await sheet.getByTestId('token-scope-row').all()) {
				const box = await row.boundingBox();
				expect(Math.abs((box?.width ?? 0) - (grid?.width ?? 0))).toBeLessThan(1);
			}
			// Scripts find a box by its scope, whatever the layout.
			await expect(sheet.locator('[data-scope="deployments:write"]')).toBeChecked();
			await page.waitForTimeout(300);
			await shot('16-token-form-deploy', false);
			// The set for an AI agent: it reads and deploys.
			await sheet.getByText('AI agent', { exact: true }).click();
			await expect(sheet.getByRole('checkbox', { name: 'Databases: Read' })).toBeChecked();
			await expect(sheet.getByRole('checkbox', { name: 'Databases: Change' })).not.toBeChecked();
			await page.waitForTimeout(300);
			await shot('16b-token-form-agent', false);
			await sheet.getByText('Deploy', { exact: true }).click();
			await sheet.getByRole('button', { name: 'Create token' }).click();
			await expect(page.getByTestId('token-login')).toBeVisible();
			await page.waitForTimeout(300);
			await shot('17-token-made', false);
			await page.keyboard.press('Escape');

			await settle(page, '/servers/installation');
			await expect(page.getByTestId('backup-state')).toContainText('Off');
			await shot('7-installation');
			await page.getByRole('button', { name: 'Set up storage' }).click();
			await expect(page.getByRole('dialog')).toBeVisible();
			await page.waitForTimeout(300);
			await shot('8-storage-form', false);
			await page.keyboard.press('Escape');

			await settle(page, '/servers/databases');
			const row = page.locator('main a[href^="/servers/databases/"]').first();
			await settle(page, (await row.getAttribute('href'))!);
			await shot('9-operators-database');
		});
	}
