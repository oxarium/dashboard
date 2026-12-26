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
		open: 'Buka app',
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

for (const locale of ['en', 'id'] as const)
	for (const theme of ['light', 'dark'] as const)
		for (const width of [1440, 390] as const) {
			test(`app store, ${locale} ${theme} ${width}`, async ({ page }) => {
				test.setTimeout(180_000);
				const t = TEXT[locale];
				const shot = (name: string, full = true) =>
					page.screenshot({
						path: `${DIR}/apps-${name}-${locale}-${theme}-${width}.png`,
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
				await settle(page, '/w/acme');
				await shot('0-home', false);

				await settle(page, '/w/acme/apps');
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
		}
