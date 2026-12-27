import { expect, test, type Page } from '@playwright/test';

// Screenshots of the app store: the list, one app, an own compose file, an install on its way, the
// app once it runs, its update. For design review. Run on demand:
// SHOTS=<dir> npx playwright test apps-shots
const DIR = process.env.SHOTS;
test.skip(!DIR, 'screenshots only on demand (SHOTS=<dir>)');
test.use({ timezoneId: 'Asia/Jakarta' });

const TEXT = {
	en: { install: 'Install', update: 'Update', open: 'Open app', nothing: 'No app matches.' },
	id: {
		install: 'Pasang',
		update: 'Perbarui',
		open: 'Buka aplikasi',
		nothing: 'Tidak ada aplikasi yang cocok.'
	}
} as const;

const FILE = `# A shop with its database, as its makers publish it
services:
  shop:
    image: ghcr.io/example/shop:4.2
    restart: always
    ports:
      - "8080:3000"
      - "9229:9229"
    environment:
      DATABASE_URL: postgresql://shop:\${DB_PASSWORD}@db:5432/shop
      SITE_NAME: \${SITE_NAME}
      CURRENCY: \${CURRENCY:-IDR}
    volumes:
      - ./uploads:/app/uploads
      - /var/run/docker.sock:/var/run/docker.sock
    depends_on:
      db:
        condition: service_healthy
    ulimits:
      nofile: 65536

  db:
    image: postgres:18
    environment:
      POSTGRES_USER: shop
      POSTGRES_PASSWORD: \${DB_PASSWORD}
    volumes:
      - data:/var/lib/postgresql

volumes:
  data:
`;

async function settle(page: Page, path: string) {
	await page.goto(path);
	await expect(page.locator('main h1').first(), path).toBeVisible({ timeout: 15_000 });
	await page.waitForLoadState('networkidle');
	await expect(page.locator('main [aria-busy="true"]:visible'), path).toHaveCount(0);
	await page.waitForTimeout(400);
}

// Each width in each language and by day and by night, in four runs instead of eight.
const RUNS = [
	['en', 'light', 1440],
	['id', 'dark', 1440],
	['id', 'light', 390],
	['en', 'dark', 390]
] as const;

/** Opens the demo in that language, theme and width; what comes back takes a picture. */
async function begin(page: Page, [locale, theme, width]: (typeof RUNS)[number]) {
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
	return (name: string, full = true) =>
		page.screenshot({
			path: `${DIR}/apps-${name}-${locale}-${theme}-${width}.png`,
			fullPage: full
		});
}

for (const run of RUNS) {
	const [locale] = run;
	test(`app store, ${run.join(' ')}`, async ({ page }) => {
		test.setTimeout(120_000);
		const t = TEXT[locale];
		const shot = await begin(page, run);
		await settle(page, '/w/acme');
		await shot('0-home', false);

		await settle(page, '/w/acme/apps');
		// Logos load as they come near: the picture is of the whole page.
		await page.evaluate(() =>
			Promise.all(
				[...document.images].map((image) => {
					image.loading = 'eager';
					return image.decode().catch(() => undefined);
				})
			)
		);
		await shot('1-list');
		await page.getByRole('searchbox').first().fill('kubernetes');
		await expect(page.getByText(t.nothing)).toBeVisible();
		await shot('1b-nothing', false);

		await settle(page, '/w/acme/apps/nextcloud');
		await shot('2-app', false);
		await page.getByTestId('app-more').locator('summary').click();
		await page.waitForTimeout(200);
		await shot('2b-app-more');
		// More memory than the server has free.
		await settle(page, '/w/acme/apps/metabase');
		await shot('2c-app-short', false);

		await settle(page, '/w/acme/apps/compose');
		await shot('3-compose-empty', false);
		await page.locator('textarea').first().fill(FILE);
		await expect(page.getByTestId('app-errors')).toBeVisible();
		await page.waitForTimeout(700);
		await shot('3b-compose-findings');

		// An install on its way: the first service runs, the others follow.
		await settle(page, '/w/acme/apps/nextcloud');
		await page.getByRole('button', { name: t.install, exact: true }).click();
		await expect(page.getByTestId('app-installing').getByRole('listitem')).toHaveCount(3);
		await page.waitForTimeout(4_500);
		await shot('4-installing', false);
		await expect(page.getByRole('link', { name: t.open })).toBeVisible({ timeout: 30_000 });
		const project = new URL(page.url()).pathname;
		await settle(page, project);
		await shot('5-running');
		await page.evaluate(() => sessionStorage.setItem('oxarium-mock-app-update', '1'));
		await settle(page, project);
		await page.getByRole('button', { name: t.update, exact: true }).click();
		await page.waitForTimeout(300);
		await shot('6-update', false);
		await page.keyboard.press('Escape');

		// Two more in the Postgres that they share.
		for (const slug of ['umami', 'miniflux']) {
			await settle(page, `/w/acme/apps/${slug}`);
			await page.getByRole('button', { name: t.install, exact: true }).click();
			await page.waitForURL(/\/p\/[^/]+$/);
		}
		await settle(page, '/w/acme/apps/database');
		await page.waitForTimeout(6_000);
		await shot('6b-database');

		// One that does not come up.
		await page.evaluate(() => sessionStorage.setItem('oxarium-mock-app-fails', '1'));
		await settle(page, '/w/acme/apps/ghost');
		await page.getByRole('button', { name: t.install, exact: true }).click();
		await expect(page.getByTestId('app-installing')).toBeVisible();
		await expect(page.locator('main [role="alert"]').first()).toBeVisible({ timeout: 30_000 });
		await page.waitForTimeout(400);
		await shot('7-failed', false);

		await settle(page, '/w/acme');
		await shot('8-home-with-app');
	});

	test(`backups of an app, ${run.join(' ')}`, async ({ page }) => {
		test.setTimeout(120_000);
		const t = TEXT[locale];
		const shot = await begin(page, run);
		const set = (key: string, value: string) =>
			page.evaluate(([key, value]) => sessionStorage.setItem(key, value), [key, value] as const);
		await set('oxarium-mock-app-nights', '9');
		await settle(page, '/w/acme/apps/nextcloud');
		await page.getByRole('button', { name: t.install, exact: true }).click();
		await expect(page.getByRole('link', { name: t.open })).toBeVisible({ timeout: 30_000 });
		const project = new URL(page.url()).pathname;
		await settle(page, project);
		await shot('9-card');
		await settle(page, `${project}/backups`);
		await shot('9b-backups');
		// The newest has the files and the database.
		await page.getByTestId('app-backup').first().getByRole('button').click();
		await expect(page.getByRole('dialog')).toBeVisible();
		await page.waitForTimeout(300);
		await shot('9c-restore', false);
		await page.keyboard.press('Escape');
		await expect(page.getByRole('dialog')).toHaveCount(0);
		// One with an older version of the app, and without its database, which stays as it is.
		await page.getByTestId('app-backup').nth(5).getByRole('button').click();
		await expect(page.getByRole('dialog')).toBeVisible();
		await page.waitForTimeout(300);
		await shot('9c2-restore-older', false);
		await page.getByRole('dialog').locator('button[type="submit"]').click();
		await page.waitForTimeout(2_500);
		await shot('9d-restoring', false);
		await expect(page.getByTestId('app-restored')).toBeVisible({ timeout: 30_000 });
		await shot('9e-restored', false);

		// Before an update they are backed up; here that fails.
		await set('oxarium-mock-app-update', '1');
		await set('oxarium-mock-app-backup-fails', '1');
		await settle(page, project);
		await page.getByRole('button', { name: t.update, exact: true }).click();
		await page.getByRole('alertdialog').getByRole('button', { name: t.update }).click();
		await expect(page.getByTestId('app-updating')).toBeVisible();
		await page.waitForTimeout(2_500);
		await shot('9f-saving', false);
		await expect(page.getByTestId('app-update-unsaved')).toBeVisible({ timeout: 30_000 });
		await shot('9g-unsaved', false);

		await set('oxarium-mock-app-disks-lost', '1');
		await settle(page, project);
		await expect(page.getByTestId('app-disks-lost')).toBeVisible();
		await shot('9h-lost', false);
		await settle(page, `${project}/backups`);
		await shot('9i-lost-backups', false);
	});
}
