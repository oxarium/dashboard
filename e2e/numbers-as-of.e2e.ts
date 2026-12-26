import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

type Locale = 'en' | 'id';
type Words = Record<string, string | undefined>;
const words = (locale: Locale): Words =>
	JSON.parse(readFileSync(join(process.cwd(), 'messages', `${locale}.json`), 'utf8')) as Words;

/** Signs in to the demo and opens Checkout's analytics, with counts as old as `ageHours` says. */
async function openAnalytics(page: Page, locale: Locale, ageHours: string | null) {
	await page.addInitScript(
		([lang, age]) => {
			localStorage.setItem('locale', lang!);
			sessionStorage.setItem('oxarium-mock-latency', '0');
			// The v1 page: what a server without oxa-analytics shows.
			sessionStorage.setItem('oxarium-mock-analytics-v2', '0');
			if (age) sessionStorage.setItem('oxarium-mock-numbers-age-h', age);
		},
		[locale, ageHours] as const
	);
	await page.goto('/?mock=demo');
	await expect(page).toHaveURL(/\/w\/acme$/);
	await page.goto('/w/acme/projects');
	await page.getByRole('link', { name: 'Checkout', exact: true }).first().click();
	await page.waitForURL(/\/p\/[^/]+$/);
	await page.goto(`${new URL(page.url()).pathname}/analytics`);
	await expect(page.locator('main dl').first()).toBeVisible();
}

for (const locale of ['en', 'id'] as const) {
	const w = words(locale);
	const line = (key: string, time: RegExp) => new RegExp(w[key]!.replace('{time}', time.source));

	test(`numbers as of (${locale}): a count that keeps up says nothing`, async ({ page }) => {
		await openAnalytics(page, locale, null);
		await expect(page.locator('main dl')).toContainText(w.analytics_new_users!);
		await expect(page.getByTestId('numbers-as-of')).toHaveCount(0);
		// The two rates are ratios of two separate counts: marked as approximate.
		for (const rate of [w.analytics_signup_rate!, w.analytics_purchase_rate!])
			await expect(
				page.locator('main dl > div').filter({ hasText: rate }).locator('dd').first()
			).toHaveText(/^\s*≈ \d/);
	});

	test(`numbers as of (${locale}): a count that is behind says its age, quietly`, async ({
		page
	}) => {
		// Users counted 5 hours ago, revenue 3 days ago.
		await openAnalytics(page, locale, '5,72');
		const ages = page.getByTestId('numbers-as-of');
		await expect(ages.locator('span')).toHaveCount(2);
		await expect(ages.locator('span').nth(0)).toHaveText(line('analytics_users_as_of', /5 \S+.*/));
		await expect(ages.locator('span').nth(1)).toHaveText(
			line('analytics_revenue_as_of', /3 \S+.*/)
		);
		// The exact time is one hover away; the line itself stays small and grey.
		await expect(ages.locator('span').nth(0)).toHaveAttribute('data-tooltip', /\d{4}/);
		await expect(ages).toHaveClass(/text-gray-11/);
		await expect(page.locator('main [role="alert"]')).toHaveCount(0);
	});

	test(`numbers as of (${locale}): only the count that is behind is named`, async ({ page }) => {
		await openAnalytics(page, locale, '0.3,30');
		const ages = page.getByTestId('numbers-as-of');
		await expect(ages.locator('span')).toHaveCount(1);
		await expect(ages).toContainText(w.analytics_revenue_as_of!.replace('{time}', '').trim());
	});
}
