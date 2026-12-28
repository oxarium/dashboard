import { expect, test, type Page } from '@playwright/test';
import { askDataApi } from './agent';

// Screenshots of the Data API screens, for design review. Run on demand:
// SHOTS=<dir> npx playwright test data-api-shots
const DIR = process.env.SHOTS;
test.skip(!DIR, 'screenshots only on demand (SHOTS=<dir>)');
test.use({ locale: 'id-ID', timezoneId: 'Asia/Jakarta' });

async function settle(page: Page, path: string) {
	await page.goto(path);
	await expect(page.locator('main h1').first(), path).toBeVisible({ timeout: 15_000 });
	await page.waitForLoadState('networkidle');
	await expect(page.locator('main [aria-busy="true"]:visible'), path).toHaveCount(0);
	await page.waitForTimeout(400);
}

for (const theme of ['light', 'dark'] as const) {
	test(`data API screens, ${theme}`, async ({ page }) => {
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
		const settings = `${project}/env/production/database/settings`;
		// A page grows the window to its own height; a dialog is shot in the window as it is.
		const shot = async (name: string, whole = true, width: 1440 | 390 = 1440) => {
			const size = { width, height: width === 390 ? 844 : 900 };
			await page.setViewportSize(size);
			if (whole) {
				await page.waitForTimeout(300);
				const height = await page.evaluate(() => {
					const main = document.querySelector('main');
					return main ? main.scrollHeight + main.getBoundingClientRect().top + 16 : innerHeight;
				});
				await page.setViewportSize({ width, height: Math.max(size.height, Math.ceil(height)) });
			}
			await page.waitForTimeout(300);
			const at = width === 390 ? '-390' : '';
			await page.screenshot({ path: `${DIR}/data-api-${name}-${theme}${at}.png` });
			await page.setViewportSize({ width: 1440, height: 900 });
		};

		// Off, then the switch with what it opens.
		await settle(page, settings);
		await shot('1-off');
		await page.getByTestId('data-api-turn-on').click();
		await expect(page.getByTestId('data-api-preview')).toBeVisible();
		await shot('2-preview', false);
		await page.setViewportSize({ width: 390, height: 844 });
		await page.waitForTimeout(300);
		await page.screenshot({ path: `${DIR}/data-api-2-preview-${theme}-390.png` });
		await page.setViewportSize({ width: 1440, height: 900 });
		// "Aktifkan" before either answer: the question says one is needed, and has the focus.
		await page.getByTestId('data-api-confirm').click();
		await expect(page.getByTestId('data-api-server').getByRole('alert')).toBeVisible();
		await expect(page.getByTestId('data-api-server').getByRole('radio').first()).toBeFocused();
		await shot('2a-server-required', false);
		await page.setViewportSize({ width: 390, height: 844 });
		await page.waitForTimeout(300);
		await page.screenshot({ path: `${DIR}/data-api-2a-server-required-${theme}-390.png` });
		await page.setViewportSize({ width: 1440, height: 900 });
		// The app's server obeys RLS here, so the advice and the fix show what that costs.
		await page
			.getByTestId('data-api-server')
			.getByText('Ya, saya memisahkan pelanggan dengan RLS')
			.click();
		await shot('2b-server-chosen', false);
		await page.getByTestId('data-api-confirm').click();
		await expect(page.getByTestId('data-api-confirm')).toHaveCount(0);

		// On: every environment with its address, beside it the advice.
		await expect(page.getByTestId('data-api-env-production')).toContainText('Aktif', {
			timeout: 10_000
		});
		await settle(page, settings);
		await shot('3-on-advice');
		await shot('3-on-advice', true, 390);
		// Its traffic on the overview: the crosshair on a bar, then the response times of a week.
		await settle(page, `${project}/env/production/database`);
		await shot('9-overview');
		const traffic = page.getByRole('region', { name: 'Trafik Data API' });
		const crosshair = async (share: number) => {
			const chart = traffic.getByRole('slider');
			await chart.scrollIntoViewIfNeeded();
			const box = (await chart.boundingBox())!;
			await page.mouse.move(box.x + box.width * share, box.y + box.height / 2);
		};
		for (const width of [1440, 390] as const) {
			const at = width === 390 ? '-390' : '';
			await page.setViewportSize({ width, height: 900 });
			await page.waitForTimeout(300);
			await traffic.getByText('24 jam').click();
			await traffic.getByText('Permintaan', { exact: true }).click();
			await crosshair(0.97);
			await page.waitForTimeout(300);
			await page.screenshot({ path: `${DIR}/data-api-9-traffic-day-${theme}${at}.png` });
			await traffic.getByText('7 hari').click();
			await traffic.getByText('Waktu jawab (p95)').click();
			await crosshair(0.6);
			await page.waitForTimeout(300);
			await page.screenshot({ path: `${DIR}/data-api-9-traffic-week-${theme}${at}.png` });
		}
		await page.setViewportSize({ width: 1440, height: 900 });
		// What a request may take, with a value that is out of its range.
		await settle(page, settings);
		await page.getByTestId('data-api-limits').getByRole('button').click();
		const limits = page.getByRole('dialog', { name: 'Batas per permintaan' });
		await shot('10-limits', false);
		await limits.getByLabel('Belum masuk').fill('90');
		await limits.getByRole('button', { name: 'Simpan' }).click();
		await expect(limits.getByText('Antara 1 dan 60 detik.')).toBeVisible();
		await shot('10-limits-wrong', false, 390);
		await limits.getByRole('button', { name: 'Batal' }).click();
		// On, with the last change not applied yet: one quiet line in production's row.
		await page.evaluate(() => sessionStorage.setItem('oxarium-mock-data-api-pending', '1'));
		await settle(page, settings);
		await expect(page.getByTestId('data-api-env-reason')).toBeVisible();
		await shot('3b-on-pending');
		await page.evaluate(() => sessionStorage.removeItem('oxarium-mock-data-api-pending'));
		await settle(page, settings);
		await page
			.getByTestId('advice-table_without_rls')
			.first()
			.getByRole('button', { name: /^Perbaiki / })
			.click();
		await expect(page.getByTestId('advice-sql')).toBeVisible();
		await shot('4-fix', false);
		await page.keyboard.press('Escape');

		// The table list with each table's state; a table without a policy says so.
		await settle(page, `${project}/env/production/database/tables`);
		await page.getByRole('button', { name: /^orders(\s|$)/ }).click();
		await expect(page.getByTestId('table-api-state')).toBeVisible();
		await shot('5-tables', false);
		// Granted with RLS off: open all the same, said in red for what it is.
		await page.getByRole('button', { name: /^events(\s|$)/ }).click();
		await expect(page.getByTestId('table-api-state')).toContainText(
			'Terbuka tanpa perlindungan: RLS mati'
		);
		await shot('5b-tables-unprotected', false);
		// Realtime: what switching it on means, then a switch at each table.
		await settle(page, settings);
		await page.getByRole('switch', { name: 'Realtime' }).click();
		await expect(page.getByRole('alertdialog')).toBeVisible();
		await shot('11-realtime', false);
		await page.getByRole('alertdialog').getByRole('button', { name: 'Aktifkan' }).click();
		await expect(page.getByRole('switch', { name: 'Realtime' })).toBeChecked();
		await page.getByRole('switch', { name: 'Hanya channel privat' }).click();
		await expect(page.getByRole('alertdialog')).toBeVisible();
		await shot('11b-private-only', false);
		await page.getByRole('alertdialog').getByRole('button', { name: 'Batal' }).click();
		await expect(page.locator('[data-sonner-toast]')).toHaveCount(0, { timeout: 10_000 });
		await shot('11c-realtime-on', false);
		await shot('11c-realtime-on', false, 390);
		await settle(page, `${project}/env/production/database/tables`);
		await page.getByRole('button', { name: /^products(\s|$)/ }).click();
		await page.getByRole('switch', { name: 'Realtime' }).click();
		await expect(page.getByRole('switch', { name: 'Realtime' })).toBeChecked();
		await expect(page.locator('[data-sonner-toast]')).toHaveCount(0, { timeout: 10_000 });
		await shot('12-table-realtime', false);
		await shot('12-table-realtime', false, 390);

		// A new table with automatic RLS on: RLS on, a ready policy chosen, its SQL open.
		await page.getByRole('button', { name: 'Tabel baru' }).click();
		const form = page.getByRole('dialog', { name: 'Tabel baru' });
		await form.getByLabel('Nama', { exact: true }).fill('notes');
		await form.getByLabel('Nama kolom 1').fill('body');
		await shot('6-new-table-no-policy', false);
		// RLS can be switched off: the table is closed, and the form says who can still read it.
		await form.getByRole('switch').click();
		await expect(form.getByTestId('rls-off-line')).toBeVisible();
		await shot('6b-new-table-rls-off', false);
		await form.getByRole('switch').click();
		await form.getByText('Hanya pemilik baris').click();
		await form.getByText('SQL', { exact: true }).click();
		await shot('7-new-table-owner', false);
		// In a short window only the middle scrolls: the title and the buttons stand still.
		await page.setViewportSize({ width: 1440, height: 640 });
		await page.waitForTimeout(300);
		await page.screenshot({ path: `${DIR}/data-api-7b-new-table-short-window-${theme}.png` });
		await page.setViewportSize({ width: 1440, height: 900 });
	});
}

// A project with 40 tables: the switch shows the first names of what opens and the count of the
// rest, what stays closed in one line; the dialog scrolls and its buttons stay.
for (const [theme, width] of [
	['light', 1440],
	['dark', 1440],
	['light', 390]
] as const) {
	test(`data API switch with 40 tables, ${theme}, ${width} px`, async ({ page }) => {
		test.setTimeout(120_000);
		await page.setViewportSize({ width, height: width < 600 ? 844 : 900 });
		await page.addInitScript((theme) => {
			localStorage.setItem('theme', theme);
			localStorage.setItem('locale', 'id');
			sessionStorage.setItem('oxarium-mock-latency', '0');
			sessionStorage.setItem('oxarium-mock-many-tables', '1');
		}, theme);
		await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' });
		await page.goto('/?mock=demo');
		await expect(page).toHaveURL(/\/w\/acme$/);
		await page.goto('/w/acme/projects');
		await page.getByRole('link', { name: 'Storefront', exact: true }).first().click();
		await expect(page).toHaveURL(/\/p\/[^/]+$/);
		const project = new URL(page.url()).pathname;
		await settle(page, `${project}/env/production/database/settings`);
		const shot = async (name: string) => {
			await page.waitForTimeout(300);
			await page.screenshot({ path: `${DIR}/data-api-8-many-${name}-${theme}-${width}.png` });
		};

		await page.getByTestId('data-api-turn-on').click();
		const preview = page.getByTestId('data-api-preview');
		await expect(preview).toBeVisible();
		await expect(
			preview.getByRole('button', { name: /^Tampilkan \d+ lainnya$/ }).first()
		).toBeVisible();
		await shot('first');
		// Every group unfolded, the closed one too.
		const more = preview.getByRole('button', { name: /^Tampilkan \d+ lainnya$/ });
		while ((await more.count()) > 0) await more.first().click();
		await page.getByTestId('data-api-server').scrollIntoViewIfNeeded();
		await expect(page.getByTestId('data-api-confirm')).toBeInViewport();
		await shot('all');
	});
}

// An agent asked for it: the request in the list, and what the approver sees before approving. The
// first one switches the Data API on, the second changes it while it is on.
for (const theme of ['light', 'dark'] as const) {
	test(`data API requests of an agent, ${theme}`, async ({ page }) => {
		test.setTimeout(120_000);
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
		const both = async (name: string) => {
			for (const width of [1440, 390]) {
				await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
				await page.waitForTimeout(300);
				const at = width === 390 ? '-390' : '';
				await page.screenshot({ path: `${DIR}/data-api-11-${name}-${theme}${at}.png` });
			}
			await page.setViewportSize({ width: 1440, height: 900 });
		};
		const row = page.getByRole('listitem').filter({ hasText: 'Ubah Data API' });
		const approve = () => row.getByRole('button', { name: 'Setujui' }).click();

		await askDataApi(page, project, {
			enabled: true,
			server_bypasses_rls: true,
			anon_timeout_ms: 10_000
		});
		await settle(page, '/w/acme/approvals');
		await both('request');
		await page.setViewportSize({ width: 390, height: 844 });
		const detail = await row.getByTestId('approval-detail').boundingBox();
		expect(detail!.width, 'the request has the width of the card').toBeGreaterThan(280);
		await page.setViewportSize({ width: 1440, height: 900 });
		await approve();
		await expect(page.getByTestId('data-api-preview')).toBeVisible();
		await both('approve-on');
		await page.getByTestId('data-api-approve').click();
		await expect(row).toHaveCount(0);

		await askDataApi(page, project, {
			max_rows: 5000,
			anon_timeout_ms: 60_000,
			server_bypasses_rls: false
		});
		await settle(page, '/w/acme/approvals');
		await approve();
		await expect(page.getByTestId('data-api-changes')).toBeVisible();
		await both('approve-change');
		await page.getByRole('dialog').getByRole('button', { name: 'Batal' }).click();

		await askDataApi(page, project, { enabled: false });
		await settle(page, '/w/acme/approvals');
		await row.first().getByRole('button', { name: 'Setujui' }).click();
		await expect(page.getByTestId('data-api-approve')).toBeEnabled();
		await both('approve-off');
	});
}
