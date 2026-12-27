import { expect, test, type Locator, type Page } from '@playwright/test';

// The shared dialog: title and footer stand still in a tall dialog, and nothing moves at rest.
// Sticky offsets count from inside the dialog's padding, so a wrong offset shows as space.

const PADDING = 20; // p-5 of dialog-content

test.beforeEach(async ({ page }) => {
	await page.addInitScript(() => {
		localStorage.setItem('locale', 'en');
		sessionStorage.setItem('oxarium-mock-latency', '0');
	});
});

async function box(locator: Locator) {
	const b = await locator.boundingBox();
	expect(b).not.toBeNull();
	return b!;
}

/** Dialog top to title block = the padding; dialog bottom to footer bottom at most 6 px. */
async function atRest(dialog: Locator) {
	// It grows a little while it opens.
	await dialog.evaluate((el) => Promise.all(el.getAnimations().map((one) => one.finished)));
	const outer = await box(dialog);
	const header = await box(dialog.locator('[data-slot="dialog-header"]').first());
	const footer = await box(dialog.locator('[data-slot="dialog-footer"]').first());
	expect(Math.abs(header.y - outer.y - PADDING)).toBeLessThanOrEqual(1);
	const below = outer.y + outer.height - (footer.y + footer.height);
	expect(below).toBeGreaterThanOrEqual(0);
	expect(below).toBeLessThanOrEqual(6);
}

async function demo(page: Page) {
	await page.goto('/?mock=demo');
	await expect(page).toHaveURL(/\/w\/acme$/);
}

test('dialog: a short dialog has the padding above its title and its footer at the bottom', async ({
	page
}) => {
	await demo(page);
	await page.goto('/w/acme/members');
	await page.getByRole('button', { name: 'Invite member' }).first().click();
	const dialog = page.getByRole('dialog', { name: 'Invite member' });
	await expect(dialog).toBeVisible();
	await atRest(dialog);
});

test('dialog: a tall dialog keeps title and footer still, and its last field shows above the footer', async ({
	page
}) => {
	await page.setViewportSize({ width: 1440, height: 640 });
	await demo(page);
	await page.goto('/w/acme/projects');
	await page.getByRole('link', { name: 'Storefront', exact: true }).first().click();
	await expect(page).toHaveURL(/\/p\/[^/]+$/);
	await page.goto(`${new URL(page.url()).pathname}/env/production/database/tables`);
	await page.getByRole('button', { name: 'New table' }).click();
	const dialog = page.getByRole('dialog', { name: 'New table' });
	await dialog.getByText('SQL', { exact: true }).click();
	await expect(dialog.getByTestId('new-table-sql')).toBeVisible();
	// Opening the SQL scrolls it into view: back to the top for the resting place.
	await dialog.evaluate((el) => (el.scrollTop = 0));
	await atRest(dialog);

	// Scrolled to the end: the title stays at the padding, the footer at the bottom, and the
	// element just above the footer ends above the footer's top edge.
	await dialog.evaluate((el) => (el.scrollTop = el.scrollHeight));
	await expect.poll(() => dialog.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
	await atRest(dialog);
	const gap = await dialog.evaluate((el) => {
		const footer = el.querySelector('[data-slot="dialog-footer"]')!;
		const last = footer.previousElementSibling ?? footer.parentElement!.previousElementSibling!;
		return footer.getBoundingClientRect().top - last.getBoundingClientRect().bottom;
	});
	expect(gap).toBeGreaterThanOrEqual(0);
});

// Pictures of two short dialogs (a form and a confirmation), for design review.
test('dialog: pictures of short dialogs', async ({ page }) => {
	const dir = process.env.SHOTS;
	test.skip(!dir, 'screenshots only on demand (SHOTS=<dir>)');
	await demo(page);
	await page.goto('/w/acme/members');
	await page.getByRole('button', { name: 'Invite member' }).first().click();
	await expect(page.getByRole('dialog', { name: 'Invite member' })).toBeVisible();
	await page.waitForTimeout(300);
	await page.screenshot({ path: `${dir}/dialog-1-invite.png` });
	await page.keyboard.press('Escape');
	await page.goto('/w/acme/tokens');
	await page.getByRole('button', { name: 'Revoke' }).first().click();
	await expect(page.getByRole('alertdialog')).toBeVisible();
	await page.waitForTimeout(300);
	await page.screenshot({ path: `${dir}/dialog-2-confirm.png` });
});
