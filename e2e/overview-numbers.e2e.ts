import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

type Locale = 'en' | 'id';
type Words = Record<string, string | undefined>;
const words = (locale: Locale): Words =>
	JSON.parse(readFileSync(join(process.cwd(), 'messages', `${locale}.json`), 'utf8')) as Words;

type Summary = {
	users: { total: number } | null;
	revenue: { currency: string; amount: number }[] | null;
	traffic: { visitors: number } | null;
	by_project: { name: string; users: number | null; revenue: number | null }[];
};

/** Signs in to the demo and opens the workspace Overview, with revenue as old as `ageHours`. */
async function openOverview(page: Page, locale: Locale, ageHours: string | null) {
	await page.addInitScript(
		([lang, age]) => {
			localStorage.setItem('locale', lang!);
			sessionStorage.setItem('oxarium-mock-latency', '0');
			if (age) sessionStorage.setItem('oxarium-mock-numbers-age-h', age);
		},
		[locale, ageHours] as const
	);
	await page.goto('/?mock=demo');
	await expect(page).toHaveURL(/\/w\/acme$/);
	await expect(page.locator('main h1')).toBeVisible();
	// The API answers inside the page (the mock), so the page is where to ask it.
	return page.evaluate(async () => {
		const list = (await (await fetch('/v1/workspaces')).json()) as {
			data: { id: string; slug: string }[];
		};
		const id = list.data.find((workspace) => workspace.slug === 'acme')!.id;
		return (await (await fetch(`/v1/workspaces/${id}/summary`)).json()) as Summary;
	});
}

const digits = (text: string | null) => (text ?? '').replace(/\D/g, '');

for (const locale of ['en', 'id'] as const) {
	const w = words(locale);

	test(`overview numbers (${locale}): users, revenue and visitors of the workspace`, async ({
		page
	}) => {
		const summary = await openOverview(page, locale, null);
		expect(summary.users!.total).toBeGreaterThan(0);
		expect(summary.revenue![0]!.amount).toBeGreaterThan(0);
		expect(summary.traffic!.visitors).toBeGreaterThan(0);

		const users = page.locator('[data-fact="users"]');
		await expect(users).toContainText(w.vital_users!);
		expect(digits(await users.locator('span').textContent())).toBe(String(summary.users!.total));
		await expect(users).toHaveAttribute('href', /\/w\/acme\/sign-in$/);

		const revenue = page.locator(`[data-fact="revenue-${summary.revenue![0]!.currency}"]`);
		await expect(revenue).toBeVisible();
		await expect(revenue).toHaveAttribute('href', /\/w\/acme\/billing$/);

		const visitors = page.locator('[data-fact="visitors"]');
		await expect(visitors).toContainText(w.overview_line_visitors!);
		// Revenue and visitors share one window, said once at the end of the line.
		const line = page.getByTestId('overview-line');
		await expect(line).toContainText(`${w.overview_line_window!}.`);
		expect((await line.textContent())!.split(w.overview_line_window!).length).toBe(2);
		expect(digits(await visitors.locator('span').textContent())).toBe(
			String(summary.traffic!.visitors)
		);
		// Revenue that keeps up says nothing about its age.
		await expect(page.getByTestId('numbers-as-of')).toHaveCount(0);
	});

	test(`overview numbers (${locale}): each project says its own, a quiet one nothing`, async ({
		page
	}) => {
		const summary = await openOverview(page, locale, null);
		const busy = summary.by_project.find((line) => (line.users ?? 0) > 0)!;
		const row = page.locator('main li').filter({ has: page.getByText(busy.name, { exact: true }) });
		await expect(row.getByTestId('project-numbers')).toContainText(w.vital_users!);
		expect(
			digits(await row.getByTestId('project-numbers').locator('span span').first().textContent())
		).toBe(String(busy.users));

		const quiet = summary.by_project.find((line) => !line.users && !line.revenue);
		if (quiet)
			await expect(
				page
					.locator('main li')
					.filter({ has: page.getByText(quiet.name, { exact: true }) })
					.getByTestId('project-numbers')
					.getByText(w.vital_users!)
			).toHaveCount(0);
	});

	test(`overview numbers (${locale}): revenue that is behind says its age`, async ({ page }) => {
		await openOverview(page, locale, '0.3,30');
		const age = page.getByTestId('numbers-as-of');
		await expect(age).toHaveText(
			new RegExp(w.analytics_revenue_as_of!.replace('{time}', /\S+.*/.source))
		);
		await expect(age).toHaveAttribute('data-tooltip', /\d{4}/);
		await expect(page.locator('main [role="alert"]')).toHaveCount(0);
	});
}
