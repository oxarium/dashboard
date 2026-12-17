import { expect, test } from '@playwright/test';
import { open } from './screens';

/**
 * A section that has an overview opens on it (owner, order 38): "Overview" is its first tab and is
 * selected when the section is entered by its own address. Sections without overview content keep
 * their first section first (Auth opens on Users).
 */
test('overview: the first tab, selected on entry, wherever a section has one', async ({ page }) => {
	test.setTimeout(180_000);
	const { workspace, project } = await open(page, 'light', 'en');
	const sections: [string, string][] = [
		[`${project}/env/production/compute`, 'Compute'],
		[`${project}/env/production/database`, 'Database'],
		[`${workspace}/database`, 'Database'],
		[`${project}/billing`, 'Billing'],
		[`${project}/analytics`, 'Analytics']
	];
	for (const [path, name] of sections) {
		await page.goto(path);
		const tabs = page.locator('main .bar nav a');
		await expect(tabs.first(), `${name} at ${path}`).toHaveText(/^Overview/);
		await expect(tabs.first(), `${name} at ${path}`).toHaveAttribute('aria-current', 'page');
	}
	// No invented overview: Auth opens on its users.
	await page.goto(`${project}/auth`);
	await expect(page.locator('main .bar nav a').first()).toHaveText(/^Users/);
});
