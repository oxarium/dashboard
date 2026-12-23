import { expect, test } from '@playwright/test';

test.beforeEach(async ({ page }) => {
	await page.addInitScript(() => {
		localStorage.setItem('locale', 'en');
		sessionStorage.setItem('oxarium-mock-latency', '0');
	});
});

test('project: deleting it names how many accounts and databases go with it', async ({ page }) => {
	await page.goto('/?mock=demo');
	await expect(page).toHaveURL(/\/w\/acme$/);
	await page.goto('/w/acme/projects');
	await page.getByRole('link', { name: 'Storefront', exact: true }).first().click();
	await expect(page).toHaveURL(/\/p\/[^/]+$/);
	await page.goto(`${new URL(page.url()).pathname}/settings`);
	await page.getByRole('button', { name: 'Delete project' }).click();
	const dialog = page.getByRole('alertdialog', { name: 'Delete project' });
	// The numbers, never a list; nothing about other projects.
	await expect(dialog).toContainText(/It takes \d+ user accounts? and \d+ databases? with it\./);
	await expect(dialog.getByRole('listitem')).toHaveCount(0);
});
