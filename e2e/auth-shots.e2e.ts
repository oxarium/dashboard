import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';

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

// The sign-in settings with what an app outside needs, in both languages and at both widths.
for (const locale of ['en', 'id'] as const)
	for (const theme of ['light', 'dark'] as const)
		for (const width of [1440, 390] as const) {
			test(`auth sign-in, ${locale}, ${theme}, ${width}`, async ({ page }) => {
				test.setTimeout(120_000);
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
				await settle(page, `${new URL(page.url()).pathname}/auth/sign-in`);
				const height = await page.evaluate(() => {
					const main = document.querySelector('main');
					return main ? main.scrollHeight + main.getBoundingClientRect().top + 16 : innerHeight;
				});
				await page.setViewportSize({ width, height: Math.max(900, Math.ceil(height)) });
				await page.waitForTimeout(300);
				await page.screenshot({ path: `${DIR}/auth-sign-in-${locale}-${theme}-${width}.png` });
			});
		}

// Adding a user: the dialog in both choices, an address the project has, the list with an invited
// account; at 1440 and 390.
for (const theme of ['light', 'dark'] as const) {
	for (const width of [1440, 390] as const) {
		test(`auth add user, ${theme}, ${width}`, async ({ page }) => {
			test.setTimeout(120_000);
			await page.setViewportSize({ width, height: 900 });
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
			const shot = async (name: string) => {
				await page.waitForTimeout(300);
				await page.screenshot({ path: `${DIR}/auth-add-${name}-${theme}-${width}.png` });
			};
			const dialog = page.getByRole('dialog');
			const open = async () => {
				await settle(page, `${project}/auth`);
				await page.getByRole('button', { name: 'Tambah pengguna' }).first().click();
				await expect(dialog).toBeVisible();
			};

			await open();
			await dialog.getByRole('textbox', { name: 'Email' }).fill('baru@example.com');
			await shot('1-invite');
			await dialog.getByText('Tambah tanpa email').click();
			await dialog.getByRole('button', { name: 'Buat' }).click();
			await shot('2-direct');
			await dialog.getByRole('button', { name: 'Tambah pengguna' }).click();
			await page.waitForURL(/\/auth\/users\/[^/?]+$/);

			await open();
			await dialog.getByRole('textbox', { name: 'Email' }).fill('baru@example.com');
			await dialog.getByRole('button', { name: 'Kirim undangan' }).click();
			await expect(dialog.getByTestId('add-user-taken')).toBeVisible();
			await shot('3-taken');

			await open();
			await dialog.getByRole('textbox', { name: 'Email' }).fill('diundang@example.com');
			await dialog.getByRole('button', { name: 'Kirim undangan' }).click();
			await page.waitForURL(/\/auth\/users\/[^/?]+$/);
			await expect(
				page.getByRole('heading', { name: 'diundang@example.com', level: 1 })
			).toBeVisible();
			await shot('4-invited-user');
			await settle(page, `${project}/auth`);
			await shot('5-list-invited');
		});
	}
}

// Who writes a shared attribute: the list and the form, in both languages and at both widths.
const copy = (locale: string) =>
	JSON.parse(readFileSync(`messages/${locale}.json`, 'utf8')) as Record<string, string>;
for (const locale of ['en', 'id'] as const)
	for (const theme of ['light', 'dark'] as const)
		for (const width of [1440, 390] as const) {
			test(`auth writers, ${locale}, ${theme}, ${width}`, async ({ page }) => {
				test.setTimeout(120_000);
				const t = copy(locale);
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
				const shot = async (name: string, whole = true) => {
					if (whole) {
						const height = await page.evaluate(() => {
							const main = document.querySelector('main');
							return main ? main.scrollHeight + main.getBoundingClientRect().top + 16 : innerHeight;
						});
						await page.setViewportSize({ width, height: Math.max(900, Math.ceil(height)) });
					}
					await page.waitForTimeout(300);
					await page.screenshot({
						path: `${DIR}/auth-writers-${name}-${locale}-${theme}-${width}.png`
					});
					if (whole) await page.setViewportSize({ width, height: 900 });
				};
				await settle(page, `${project}/auth/attributes`);
				await shot('1-list');
				await page.getByRole('button', { name: t.enduser_attr_add }).first().click();
				const dialog = page.getByRole('dialog');
				await dialog.getByLabel(t.field_name!).fill('region');
				await dialog.getByRole('combobox', { name: t.enduser_attr_scope }).click();
				await page.getByRole('option', { name: t.enduser_attr_scope_workspace }).click();
				await expect(dialog.getByTestId('attribute-writers-select')).toBeVisible();
				await shot('2-form', false);
				await dialog.getByTestId('attribute-writers-select').click();
				await page.getByRole('option', { name: 'Checkout' }).click();
				await page.getByRole('option', { name: 'Search' }).click();
				await shot('3-form-chosen', false);
			});
		}
