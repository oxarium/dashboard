import { expect, test, type Page } from '@playwright/test';
import { DEMO_CLOUD } from './screens';

// Contract leaving.md: a workspace's deletion is scheduled and undone, its data exported, and an
// account deleted only once nothing holds it.

function watch(page: Page): string[] {
	const problems: string[] = [];
	page.on('pageerror', (error) => problems.push(`pageerror: ${error.message}`));
	page.on('console', (message) => {
		const text = message.text();
		if (message.type() === 'error' && !text.startsWith('Failed to load resource'))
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

test('an owner exports the data, schedules the deletion, and restores the workspace', async ({
	page
}) => {
	const problems = watch(page);
	await page.goto(DEMO_CLOUD);
	await expect(page).toHaveURL(/\/w\/acme$/);
	await page.goto('/w/acme/settings');

	// The export: preparing, then ready with its link; one a day.
	await page.getByRole('button', { name: 'Export data' }).click();
	await expect(
		page.getByText("Export requested. The owners get an email when it's ready.")
	).toBeVisible();
	const item = page.getByTestId('workspace-export');
	await expect(item).toContainText('Preparing');
	await expect(item).toContainText('Ready', { timeout: 20_000 });
	await expect(item.getByRole('link', { name: 'workspace.json' })).toBeVisible();
	await page.getByRole('button', { name: 'Export data' }).click();
	await expect(page.getByText('Too many attempts', { exact: false })).toBeVisible();

	// The deletion is scheduled, not done: the workspace stays, with its date and the way back.
	await page.getByRole('button', { name: 'Delete workspace' }).click();
	const dialog = page.getByRole('dialog');
	await expect(dialog).toContainText('A paid period is not refunded.');
	await dialog.getByLabel(/^Type Acme/).fill('Acme');
	await dialog.getByRole('button', { name: 'Delete workspace' }).click();
	await expect(page.getByText(/^Acme will be deleted on /)).toBeVisible();
	const banner = page.getByTestId('workspace-pending-deletion');
	await expect(banner).toContainText('This workspace will be deleted on');
	await expect(page.getByRole('button', { name: 'Delete workspace' })).toHaveCount(0);

	// On every page of it; nothing new starts.
	await page.goto('/w/acme');
	await expect(banner).toBeVisible();
	await expect(page.getByRole('button', { name: 'Create project' }).first()).toBeDisabled();

	// Operators see it among the pending deletions.
	await page.goto('/admin/workspaces?status=pending_deletion');
	await expect(page.getByRole('row')).toHaveCount(2);
	await page.getByRole('link', { name: 'Acme' }).click();
	await expect(page.getByTestId('admin-purge-at')).toContainText('Deleted on');

	// The owner restores it.
	await page.goto('/w/acme');
	await banner.getByRole('button', { name: 'Restore workspace' }).click();
	await expect(page.getByText('Acme is restored.')).toBeVisible();
	await expect(banner).toHaveCount(0);
	expect(problems).toEqual([]);
});

test('an operator restores a workspace pending deletion', async ({ page }) => {
	const problems = watch(page);
	await page.goto(DEMO_CLOUD);
	await expect(page).toHaveURL(/\/w\/acme$/);
	await page.goto('/w/acme/settings');
	await page.getByRole('button', { name: 'Delete workspace' }).click();
	await page
		.getByRole('dialog')
		.getByLabel(/^Type Acme/)
		.fill('Acme');
	await page.getByRole('dialog').getByRole('button', { name: 'Delete workspace' }).click();
	await expect(page.getByTestId('workspace-pending-deletion')).toBeVisible();

	await page.goto('/admin/workspaces?status=pending_deletion');
	await page.getByRole('link', { name: 'Acme' }).click();
	const purge = page.getByTestId('admin-purge-at');
	await purge.getByRole('button', { name: 'Restore workspace' }).click();
	await expect(page.getByText('Acme is restored.')).toBeVisible();
	await expect(purge).toHaveCount(0);

	await page.goto('/admin/workspaces?status=pending_deletion');
	await expect(page.getByRole('row', { name: /Acme/ })).toHaveCount(0);
	expect(problems).toEqual([]);
});

test('an account that still owns a workspace is not deleted, and the dialog says why', async ({
	page
}) => {
	const problems = watch(page);
	await page.goto('/?mock=demo');
	await expect(page).toHaveURL(/\/w\/acme$/);
	await page.goto('/account');
	await page.getByRole('button', { name: 'Delete account' }).click();
	const dialog = page.getByRole('dialog');
	await dialog.getByLabel(/^Type rani@example\.com/).fill('rani@example.com');
	await dialog.getByRole('button', { name: 'Delete account' }).click();
	await expect(dialog).toContainText('You still own a workspace');
	await expect(page).toHaveURL(/\/account$/);
	expect(problems).toEqual([]);
});
