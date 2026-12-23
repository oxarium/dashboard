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
	});
});

/** The mock's session was signed in an hour ago: the next guarded action asks again. */
const staleSignIn = (page: Page) =>
	page.evaluate(() => sessionStorage.setItem('oxarium-mock-stale-sign-in', '1'));

test('recent sign-in: a database password asks once more, cancel does nothing', async ({
	page
}) => {
	const problems = watch(page);
	await page.goto('/?mock=demo');
	await expect(page).toHaveURL(/\/w\/acme$/);
	await page.goto('/w/acme/projects');
	await page.getByRole('link', { name: 'Storefront', exact: true }).first().click();
	await expect(page).toHaveURL(/\/p\/[^/]+$/);
	await page.goto(`${new URL(page.url()).pathname}/env/production/database`);

	const show = page.getByRole('button', { name: 'Show password' }).first();
	const dialog = page.getByRole('dialog', { name: "Confirm it's you" });
	const password = page.getByTestId('db-password');

	// Cancel: nothing shown, nothing said.
	await staleSignIn(page);
	await show.click();
	await expect(dialog).toBeVisible();
	await dialog.getByRole('button', { name: 'Cancel' }).click();
	await expect(dialog).toHaveCount(0);
	await expect(password).toHaveCount(0);
	await expect(page.locator('[data-sonner-toast]')).toHaveCount(0);

	// A wrong code is said on the field; a recovery code confirms, and the password shows.
	await show.click();
	await expect(dialog).toBeVisible();
	const code = dialog.getByLabel('Authenticator code or recovery code');
	await code.fill('000000');
	await dialog.getByRole('button', { name: 'Confirm' }).click();
	await expect(dialog.getByText("That code didn't match. Try the latest one.")).toBeVisible();
	await code.fill('demo-rec1-0001');
	await dialog.getByRole('button', { name: 'Confirm' }).click();
	await expect(dialog).toHaveCount(0);
	await expect(password.first()).toBeVisible();

	// Confirmed for ten minutes: the next one goes straight through.
	await page.getByRole('button', { name: 'Hide password' }).first().click();
	await show.click();
	await expect(dialog).toHaveCount(0);
	await expect(password.first()).toBeVisible();

	expect(problems).toEqual([]);
});
