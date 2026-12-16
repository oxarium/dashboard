import { expect, test, type Page } from '@playwright/test';

/** Fails the test on any CSP / Trusted Types violation, uncaught error or console error. */
function watch(page: Page): string[] {
	const problems: string[] = [];
	page.on('pageerror', (error) => problems.push(`pageerror: ${error.message}`));
	page.on('console', (message) => {
		const text = message.text();
		if (/Content Security Policy|TrustedHTML|TrustedScript|Trusted Type/i.test(text))
			problems.push(`console: ${text}`);
		else if (message.type() === 'error' && !text.startsWith('Failed to load resource'))
			problems.push(`console.error: ${text}`);
	});
	return problems;
}

test.beforeEach(async ({ page }) => {
	await page.addInitScript(() => {
		localStorage.setItem('locale', 'en');
		sessionStorage.setItem('oxarium-mock-latency', '0');
		// The v1 page: what a server without oxa-analytics shows.
		sessionStorage.setItem('oxarium-mock-analytics-v2', '0');
		document.addEventListener('securitypolicyviolation', (event) => {
			console.error(`Content Security Policy violation: ${event.violatedDirective}`);
		});
	});
});

/** Signs in to the demo (Rani: owner) and opens a project's Analytics pillar. */
async function openAnalytics(page: Page, project: string): Promise<void> {
	await page.goto('/?mock=demo');
	await expect(page).toHaveURL(/\/w\/acme$/);
	await page.goto('/w/acme/projects');
	await page.getByRole('link', { name: project, exact: true }).first().click();
	await expect(page).toHaveURL(/\/p\/[^/]+$/);
	await page
		.getByRole('navigation', { name: 'Project navigation' })
		.getByRole('link', { name: 'Analytics' })
		.click();
	await expect(page.getByRole('heading', { name: 'Analytics', level: 1 })).toBeVisible();
}

test('analytics: the period scopes everything, the chart has a table, lists are ranked', async ({
	page
}) => {
	const problems = watch(page);
	await openAnalytics(page, 'Storefront');

	// Seven days by default: seven points.
	const chart = page.getByRole('slider', { name: 'Visitors' });
	await expect(chart).toHaveAttribute('aria-valuemax', '6');
	const visitors = page.locator('dl > div').filter({ hasText: 'Visitors' }).locator('dd > span');
	const week = await visitors.first().innerText();

	// Thirty days: more points and a bigger total; a day shows hours.
	await page.locator('label').filter({ hasText: '30 days' }).click();
	await expect(chart).toHaveAttribute('aria-valuemax', '29');
	await expect(visitors.first()).not.toHaveText(week);
	await page.locator('label').filter({ hasText: '24 hours' }).click();
	await expect(chart).toHaveAttribute('aria-valuemax', '23');

	// The other measure, and the same numbers as a table.
	await page.locator('label').filter({ hasText: 'Page views' }).click();
	const pageviews = page.getByRole('slider', { name: 'Page views' });
	await expect(pageviews).toBeVisible();
	await page.getByRole('button', { name: 'Table' }).click();
	await expect(page.getByRole('columnheader', { name: 'Time' })).toBeVisible();
	await expect(page.getByRole('columnheader', { name: 'Page views' })).toBeVisible();
	await expect(page.getByRole('row')).toHaveCount(25);

	// Ranked lists: largest first, every row with its number.
	const pages = page.getByRole('region', { name: 'Top pages' }).getByRole('listitem');
	const counts = (await pages.locator('span.tabular-nums').allInnerTexts()).map((text) =>
		Number(text.replace(/\D/g, ''))
	);
	expect(counts.length).toBeGreaterThan(2);
	expect(counts).toEqual([...counts].sort((a, b) => b - a));
	await expect(page.getByRole('region', { name: 'Referrers' })).toContainText('Direct');
	await expect(page.getByRole('region', { name: 'Events' })).toContainText('add_to_cart');

	// Ninety days is the longest period.
	await page.getByRole('button', { name: 'Chart' }).click();
	await page.locator('label').filter({ hasText: '90 days' }).click();
	await expect(pageviews).toHaveAttribute('aria-valuemax', '89');

	// Settings: off stops the counting and says so; erasing asks for the project's name.
	await page.getByRole('button', { name: 'Settings' }).click();
	const settings = page.getByRole('dialog', { name: 'Analytics settings' });
	await expect(settings.getByLabel('Time zone')).toHaveValue('Asia/Jakarta');
	await settings.getByLabel('Paths to leave out, one per line').fill('admin');
	await settings.getByRole('button', { name: 'Save' }).click();
	await expect(settings.getByText('Up to 20 paths, each starting with /.')).toBeVisible();
	await settings.getByLabel('Paths to leave out, one per line').fill('/admin');
	await settings.getByRole('switch', { name: 'Count visits' }).click();
	await settings.getByRole('button', { name: 'Save' }).click();
	await expect(settings).toHaveCount(0);
	await expect(page.getByText('Analytics is off')).toBeVisible();
	await page.getByRole('button', { name: 'Turn on' }).click();
	await expect(page.getByRole('slider')).toBeVisible();
	await page.getByRole('button', { name: 'Settings' }).click();
	await expect(settings.getByLabel('Paths to leave out, one per line')).toHaveValue('/admin');
	await settings.getByRole('button', { name: 'Erase data' }).click();
	const erase = page.getByRole('dialog', { name: 'Erase the analytics of Storefront?' });
	await expect(erase.getByRole('button', { name: 'Erase data' })).toBeDisabled();
	await erase.getByRole('textbox').fill('Storefront');
	await erase.getByRole('button', { name: 'Erase data' }).click();
	await expect(page.getByText('Analytics data erased')).toBeVisible();
	await expect(page.getByRole('heading', { name: 'No visits recorded yet' })).toBeVisible();

	expect(problems).toEqual([]);
});

test('analytics: before the first visit, the tag to add and no invented traffic', async ({
	page
}) => {
	const problems = watch(page);
	await openAnalytics(page, 'Billing API');

	await expect(page.getByRole('heading', { name: 'No visits recorded yet' })).toBeVisible();
	await expect(page.locator('code')).toContainText('<script defer src="/_oxarium/a.js">');
	// What the platform knows without the tag is still shown; traffic figures are not.
	await expect(page.getByText('New users')).toBeVisible();
	await expect(page.getByText('Visitors')).toHaveCount(0);
	await expect(page.getByRole('slider')).toHaveCount(0);

	expect(problems).toEqual([]);
});
