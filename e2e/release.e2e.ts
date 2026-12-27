import { expect, test, type Page } from '@playwright/test';

// A newer release is out. Whoever runs the server hears of it where they look anyway, in a
// project's "Needs you", and installs it on the installation page. The server does that by itself:
// the page waits where it is, and loads itself again once the new release runs.

const settle = async (page: Page, path: string) => {
	await page.goto(path);
	await expect(page.locator('main h1').first()).toBeVisible();
	await page.waitForLoadState('networkidle');
};

/** The demo with this scenario (src/lib/mock/release.ts); answers the address of a project. */
async function begin(page: Page, scenario: string | null): Promise<string> {
	await page.addInitScript(() => {
		localStorage.setItem('locale', 'en');
		sessionStorage.setItem('oxarium-mock-latency', '0');
	});
	await page.goto('/?mock=demo');
	await expect(page).toHaveURL(/\/w\/acme$/);
	if (scenario)
		await page.evaluate((s) => sessionStorage.setItem('oxarium-mock-release', s), scenario);
	await settle(page, '/w/acme/projects');
	await page.getByRole('link', { name: 'Storefront', exact: true }).first().click();
	await expect(page).toHaveURL(/\/p\/[^/]+$/);
	return new URL(page.url()).pathname;
}

test('a newer release: heard of in a project, installed with one click', async ({ page }) => {
	const project = await begin(page, 'newer');
	await settle(page, project);
	const line = page.getByTestId('today-release');
	await expect(line).toContainText('Oxarium 0.1.2 is out');
	await line.getByRole('link').first().click();
	await expect(page).toHaveURL(/\/servers\/installation$/);

	const card = page.getByTestId('release');
	const news = page.getByTestId('release-news');
	await expect(card).toContainText('0.1.1');
	await expect(news).toContainText('0.1.2 is out');
	await expect(news.getByRole('link', { name: 'What’s new' })).toHaveAttribute(
		'href',
		/\/oxarium\/oxarium\/releases\/tag\/v0\.1\.2$/
	);
	await expect(page.getByTestId('release-command')).toHaveCount(0);

	// The sign-in is an hour old: whoever has only the open session upgrades nothing.
	await page.evaluate(() => sessionStorage.setItem('oxarium-mock-stale-sign-in', '1'));
	const upgrade = news.getByRole('button', { name: 'Upgrade' });
	await upgrade.click();
	const dialog = page.getByRole('dialog', { name: "Confirm it's you" });
	await dialog.getByRole('button', { name: 'Cancel' }).click();
	await expect(dialog).toHaveCount(0);
	await expect(news).toContainText('0.1.2 is out');
	await expect(page.locator('[data-sonner-toast]')).toHaveCount(0);

	// Confirmed, it runs; the page loads itself again with the new release.
	await upgrade.click();
	await dialog.getByLabel('Authenticator code or recovery code').fill('demo-rec1-0001');
	const loaded = page.waitForEvent('load', { timeout: 20_000 });
	await dialog.getByRole('button', { name: 'Confirm' }).click();
	await expect(news).toContainText('Upgrading to 0.1.2…');
	await expect(news.getByRole('button')).toHaveCount(0);
	await loaded;
	await expect(card).toContainText('0.1.2');
	await expect(card).toContainText('Up to date');
	await expect(news).toHaveCount(0);
	await settle(page, project);
	await expect(line).toHaveCount(0);
});

test('an upgrade that does not work: the old release runs again, and says why', async ({
	page
}) => {
	await begin(page, 'broken');
	await settle(page, '/servers/installation');
	const news = page.getByTestId('release-news');
	await news.getByRole('button', { name: 'Upgrade' }).click();
	await expect(news).toContainText('Upgrading to 0.1.2…');
	await expect(news).toContainText('The upgrade to 0.1.2 did not work', { timeout: 20_000 });
	await expect(news).toContainText('upgrade to 0.1.2 failed; 0.1.1 runs again');
	await expect(page.getByTestId('release')).toContainText('0.1.1');
	await news.getByRole('button', { name: 'Try again' }).click();
	await expect(news).toContainText('Upgrading to 0.1.2…');
});

test('a server that cannot do it by itself shows the line to run there', async ({ page }) => {
	await begin(page, 'manual');
	await settle(page, '/servers/installation');
	await expect(page.getByTestId('release-news')).toContainText('0.1.2 is out');
	await expect(page.getByRole('button', { name: 'Upgrade' })).toHaveCount(0);
	await expect(page.getByTestId('release-command')).toContainText(
		'releases/download/v0.1.2/install.sh | sudo sh -s -- upgrade --version 0.1.2'
	);
});

test('with the newest release there is nothing to do', async ({ page }) => {
	const project = await begin(page, null);
	await settle(page, project);
	await expect(page.getByTestId('today-release')).toHaveCount(0);
	await settle(page, '/servers/installation');
	await expect(page.getByTestId('release')).toContainText('Up to date');
	await expect(page.getByTestId('release-news')).toHaveCount(0);
});
