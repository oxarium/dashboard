import { expect, test, type Page } from '@playwright/test';

// Screenshots of the installation's backup (each state, the recovery key before and after it is
// confirmed, the storage form), its line under "Needs you", a provider's settings for apps, a
// project's manual linking and a service whose image was lost, for design review. Run on demand:
// SHOTS=<dir> npx playwright test installation-shots
const DIR = process.env.SHOTS;
test.skip(!DIR, 'screenshots only on demand (SHOTS=<dir>)');
test.use({ timezoneId: 'Asia/Jakarta' });

const TEXT = {
	en: {
		question: 'Is the recovery key kept in a safe place?',
		yes: 'Yes, it is',
		confirmed: 'Confirmed by',
		setStorage: 'Set up storage',
		needs: 'Confirm the recovery key',
		google: 'Set up Google',
		apps: 'For apps',
		add: 'Add',
		linking: 'A signed-in user can connect another login',
		lost: 'The image was on the old server. Deploy again.',
		again: 'Deploy again'
	},
	id: {
		question: 'Apakah kunci pemulihan disimpan di tempat yang aman?',
		yes: 'Ya, sudah',
		confirmed: 'Dikonfirmasi oleh',
		setStorage: 'Atur penyimpanan',
		needs: 'Konfirmasi kunci pemulihan',
		google: 'Atur Google',
		apps: 'Untuk app',
		add: 'Tambah',
		linking: 'Pengguna yang sudah masuk bisa menyambungkan login lain',
		lost: 'Image-nya ada di server lama. Deploy lagi.',
		again: 'Deploy lagi'
	}
} as const;

async function settle(page: Page, path: string) {
	await page.goto(path);
	await expect(page.locator('main h1').first(), path).toBeVisible({ timeout: 15_000 });
	await page.waitForLoadState('networkidle');
	await expect(page.locator('main [aria-busy="true"]:visible'), path).toHaveCount(0);
	await page.waitForTimeout(400);
}

const scenario = (page: Page, name: string | null) =>
	page.evaluate((name) => {
		if (name) sessionStorage.setItem('oxarium-mock-backup', name);
		else sessionStorage.removeItem('oxarium-mock-backup');
	}, name);

for (const locale of ['en', 'id'] as const)
	for (const theme of ['light', 'dark'] as const)
		for (const width of [1440, 390] as const) {
			test(`installation screens, ${locale} ${theme} ${width}`, async ({ page }) => {
				test.setTimeout(240_000);
				const t = TEXT[locale];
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
					await page.screenshot({ path: `${DIR}/${name}-${locale}-${theme}-${width}.png` });
					if (whole) await page.setViewportSize({ width, height: 900 });
				};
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

				// 1. Each state of the backup.
				for (const name of ['late', 'none', 'off', 'server', 'superseded', 'recovered'] as const) {
					await scenario(page, name);
					await settle(page, '/servers/installation');
					await expect(page.getByTestId('backup-state')).toBeVisible();
					// Ten failures for one reason: the reason is said once.
					if (name === 'late') await expect(page.getByText('The bucket refused')).toHaveCount(1);
					await shot(`1-backup-${name}`);
				}
				// Nobody can sign in to a workspace's apps: above the backup, and beside the card.
				await scenario(page, null);
				for (const reason of ['database', 'router'] as const) {
					await page.evaluate(
						(state) => sessionStorage.setItem('oxarium-mock-signin-state', state),
						`away:${reason}`
					);
					await settle(page, '/servers/installation');
					await expect(page.getByTestId('sign-in-unavailable')).toBeVisible();
					await shot(`1-sign-in-${reason}`);
				}
				await settle(page, '/w/acme/sign-in?open=sign-in-state');
				await shot('1-sign-in-card', false);
				await settle(page, '/servers/status');
				await shot('1-sign-in-status');
				// The rule that tells of it, among the others.
				await settle(page, '/w/acme/alerts/rules');
				await shot('1-sign-in-rules');
				await page.evaluate(() => sessionStorage.removeItem('oxarium-mock-signin-state'));
				// `off` leads to the storage form.
				await scenario(page, 'off');
				await settle(page, '/servers/installation');
				await page.getByRole('button', { name: t.setStorage }).click();
				await expect(page.getByRole('dialog')).toBeVisible();
				await page.waitForTimeout(300);
				await shot('1-storage-form', false);
				await page.keyboard.press('Escape');

				// 2. A new key nobody confirmed: asked on Today, asked on the page, then one quiet line.
				await scenario(page, 'key');
				await page.goto('/w/acme/projects');
				await page.getByRole('link', { name: 'Storefront', exact: true }).first().click();
				await expect(page).toHaveURL(/\/p\/[^/]+$/);
				const project = new URL(page.url()).pathname;
				await settle(page, project);
				await expect(page.getByTestId('today-backup')).toContainText(t.needs);
				await shot('2-today-needs');
				await settle(page, '/servers/installation');
				await expect(page.getByTestId('recovery-key-question')).toContainText(t.question);
				await shot('2-key-question');
				await page.getByRole('button', { name: t.yes }).click();
				await expect(page.getByTestId('recovery-key-confirmed')).toContainText(t.confirmed);
				// The refetched attempts (new rows, the same count) stay on pages of ten.
				await expect(page.locator('[data-testid="backup-attempt"]:visible')).toHaveCount(10);
				await expect(page.locator('[data-sonner-toast]')).toHaveCount(0, { timeout: 15_000 });
				await shot('2-key-confirmed');
				await settle(page, project);
				await expect(page.getByTestId('today-backup')).toHaveCount(0);
				await scenario(page, null);

				// 3. A provider's settings for apps: closed at first, then open with an iOS client id.
				await settle(page, '/w/acme/sign-in');
				await page.getByRole('button', { name: t.google, exact: true }).click();
				const dialog = page.getByRole('dialog');
				const apps = dialog.getByTestId('way-apps');
				await expect(apps).not.toHaveAttribute('open', /.*/);
				await page.waitForTimeout(300);
				await shot('3-provider-closed', false);
				await apps.locator('summary').click();
				await dialog.locator('#way-client-ids').fill('1234-ios.apps.googleusercontent.com');
				await dialog.locator('#way-client-ids').press('Enter');
				await dialog
					.locator('#way-scopes')
					.fill('https://www.googleapis.com/auth/calendar.readonly');
				await dialog.locator('#way-scopes').press('Enter');
				await page.waitForTimeout(300);
				await shot('3-provider-apps', false);
				await page.keyboard.press('Escape');

				// 4. The project's manual linking, beside sign-up.
				await settle(page, `${project}/auth/sign-up`);
				await expect(page.getByText(t.linking)).toBeVisible();
				await shot('4-manual-linking');

				// 5. After a restore the images of the old server's registry are gone.
				await page.evaluate(() => sessionStorage.setItem('oxarium-mock-image-lost', '1'));
				await settle(page, `${project}/env/production/compute/services`);
				const lost = page.getByTestId('service-image-lost').first();
				await expect(lost).toContainText(t.lost);
				await expect(lost.getByRole('button', { name: t.again })).toBeVisible();
				// One deployment brings every image back: one button, on the first such row.
				await expect(page.getByRole('button', { name: t.again })).toHaveCount(1);
				await shot('5-image-lost');
				await lost.getByRole('button', { name: t.again }).click();
				await expect(page.getByRole('dialog')).toBeVisible();
				await page.waitForTimeout(300);
				await shot('5-image-lost-deploy', false);
			});
		}
