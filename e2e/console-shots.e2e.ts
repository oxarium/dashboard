import { expect, test, type Page } from '@playwright/test';
import { firstLink } from './screens';

// Screenshots of the password change, the project delete, the previews' webhook key and what a
// self-hosted server offers instead of plans (scaling, a database's memory and sleep, a full
// disk), the restart an app needs for its new database, and the server's own pages of one thing (a
// server, a workload, a database), for design review. Run on demand:
// SHOTS=<dir> npx playwright test console-shots
const DIR = process.env.SHOTS;
test.skip(!DIR, 'screenshots only on demand (SHOTS=<dir>)');
test.use({ timezoneId: 'Asia/Jakarta' });

const TEXT = {
	en: {
		rotate: 'Rotate the app password',
		rotateTitle: 'Rotate the app password?',
		confirm: 'Rotate',
		del: 'Delete project',
		actions: 'Actions',
		scale: 'Scale',
		create: 'Create database'
	},
	id: {
		rotate: 'Ganti kata sandi app',
		rotateTitle: 'Ganti kata sandi app?',
		confirm: 'Ganti',
		del: 'Hapus project',
		actions: 'Aksi',
		scale: 'Skala',
		create: 'Buat database'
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
				// The planned maintenance in its window: on a phone the button goes under the text.
				// The whole panel in view, with no toast left over it.
				const planned = page.getByTestId('planned-maintenance');
				await expect(page.locator('[data-sonner-toast]')).toHaveCount(0, { timeout: 15_000 });
				await planned.evaluate((el) => el.scrollIntoView({ block: 'center' }));
				await page.waitForTimeout(200);
				await shot('3e-planned-maintenance');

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

				// 6. Scaling a service on a self-hosted server: instances, a size by its memory, sleep;
				// then more than the servers have room for.
				await settle(page, `${project}/env/preview/compute/services`);
				await page
					.getByRole('button', { name: new RegExp(`^${t.actions}: `) })
					.first()
					.click();
				await page.getByRole('menuitem', { name: t.scale, exact: true }).click();
				const scale = page.getByRole('dialog');
				await expect(scale.locator('#scale-replicas')).toBeVisible();
				await page.waitForTimeout(300);
				await shot('6a-scale');
				await scale.locator('#scale-replicas').fill('10');
				await scale.locator('[aria-labelledby="scale-memory-label"]').click();
				await page.getByRole('option').last().click();
				await scale.locator('button[type="submit"]').click();
				// Ten of the largest size: the size is too big, said on the size field.
				await expect(scale.locator('#scale-memory-error')).toBeVisible();
				await page.waitForTimeout(200);
				await shot('6b-scale-no-room');
				await page.keyboard.press('Escape');
				await expect(scale).toHaveCount(0);

				// 7. A database's memory and sleep, set by the server's operator.
				await settle(page, `${project}/env/production/database/settings`);
				const memory = page.locator('#db-memory');
				await memory.scrollIntoViewIfNeeded();
				await page.waitForTimeout(200);
				await shot('7a-db-memory-sleep');
				await memory.locator('#db-sleep').click();
				await expect(page.getByRole('option').first()).toBeVisible();
				await page.waitForTimeout(200);
				await shot('7b-db-sleep-options');
				await page.keyboard.press('Escape');

				// 8. The server's disk is almost full: every page of the database says so.
				await page.evaluate(() => sessionStorage.setItem('oxarium-mock-disk-full', '1'));
				await settle(page, `${project}/env/production/database/settings`);
				await expect(page.locator('main .notice[role="status"]')).toBeVisible();
				await shot('8-disk-full');
				await page.evaluate(() => sessionStorage.removeItem('oxarium-mock-disk-full'));

				// 9. An app that ran before its database: the restart that passes the address on.
				await page.goto('/w/acme/projects');
				await page.getByRole('link', { name: 'Search', exact: true }).first().click();
				await expect(page).toHaveURL(/\/p\/[^/]+$/);
				const search = new URL(page.url()).pathname;
				await settle(page, `${search}/env/production/database`);
				await page.getByRole('button', { name: t.create }).click();
				const stale = page.getByTestId('stale-services');
				await expect(stale).toBeVisible({ timeout: 20_000 });
				await expect(page.locator('[data-sonner-toast]')).toHaveCount(0, { timeout: 15_000 });
				await shot('9a-database-restart');
				await settle(page, search);
				await expect(stale).toBeVisible();
				await stale.evaluate((el) => el.scrollIntoView({ block: 'center' }));
				await page.waitForTimeout(200);
				await shot('9b-project-restart');

				// 10. The server's own pages of one thing.
				for (const [name, list] of [
					['10a-server', '/servers/nodes'],
					['10b-workload', '/servers/workloads'],
					['10c-database', '/servers/databases']
				]) {
					await settle(page, await firstLink(page, list, `main a[href^="${list}/"]`));
					await shot(name);
				}
			});
		}
