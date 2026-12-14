import { expect, test } from '@playwright/test';
import { open } from './screens';

// What keeps a cold load short on a slow connection (README, "Speed"). `scripts/speed.mjs`
// measures it; these say that each piece is still in place.

test('speed: text files go over the wire compressed', async ({ page, request }) => {
	await open(page, 'light', 'en');
	const entry = await page.locator('link[rel="modulepreload"]').first().getAttribute('href');
	for (const path of ['/', entry!, '/preload.js']) {
		const response = await request.get(path, { headers: { 'accept-encoding': 'br' } });
		expect(response.headers()['content-encoding'], path).toBe('br');
	}
});

test('speed: a cold load of a deep address asks for that route’s code at once', async ({
	page
}) => {
	const { project } = await open(page, 'light', 'en');
	const sent: string[] = [];
	page.on('request', (request) => sent.push(new URL(request.url()).pathname));
	await page.goto(`${project}/env/production/compute`);
	await expect(page.locator('main h1').first()).toBeVisible();
	// The page shell knows only the app's entry; preload.js adds the layouts and the page.
	const asked = await page
		.locator('head link[rel="modulepreload"][href*="/_app/immutable/nodes/"]')
		.evaluateAll((links) => links.map((link) => new URL((link as HTMLLinkElement).href).pathname));
	expect(asked.length).toBeGreaterThanOrEqual(4);
	// And nothing the route needed was left to be found later.
	const nodes = sent.filter((path) => path.startsWith('/_app/immutable/nodes/'));
	expect(nodes.filter((path) => !asked.includes(path))).toEqual([]);
});

test('speed: a link that takes the keyboard focus preloads its page', async ({ page }) => {
	const { project } = await open(page, 'light', 'en');
	await page.goto(project);
	await expect(page.locator('main h1').first()).toBeAttached();
	await page.waitForLoadState('networkidle');
	const link = page.getByRole('navigation').getByRole('link', { name: 'Compute' }).first();
	const node = page.waitForRequest(/\/_app\/immutable\/nodes\//);
	await link.focus();
	await node;
	await expect(page).toHaveURL(new RegExp(`${project}$`));
});

test('speed: a section’s code loads when the focus reaches its tab', async ({ page }) => {
	const { project } = await open(page, 'light', 'en');
	await page.goto(`${project}/env/production/compute`);
	await expect(page.locator('main .rows > .row').first()).toBeVisible();
	await page.waitForLoadState('networkidle');
	const tab = page.getByRole('link', { name: 'Deployments', exact: true }).first();
	const chunk = page.waitForRequest(/\/_app\/immutable\/chunks\//);
	await tab.focus();
	await chunk;
	await tab.click();
	await expect(page).toHaveURL(/\/compute\/deployments$/);
	await expect(page.locator('main .rows > .row').first()).toBeVisible();
});
