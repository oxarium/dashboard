import { expect, test, type Page } from '@playwright/test';
import { DEMO_CLOUD } from './screens';

/** Fails the test on any CSP / Trusted Types violation, uncaught error or console error. */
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

test('operators find an account, disable it with the typed email and a reason, enable it', async ({
	page
}) => {
	const problems = watch(page);
	await page.goto(DEMO_CLOUD);
	await expect(page).toHaveURL(/\/w\/acme$/);
	await page.goto('/admin/users');

	const nav = page.getByRole('navigation', { name: 'Admin console navigation' });
	await expect(nav.getByRole('link', { name: 'Users' })).toHaveAttribute('aria-current', 'page');
	for (const name of ['Workspaces', 'Projects', 'Subscriptions', 'Capacity', 'Nodes', 'Operators'])
		await expect(nav.getByRole('link', { name })).toBeVisible();

	// Search lives in the URL.
	await page.getByRole('searchbox', { name: 'Search name or email' }).fill('sari');
	await expect(page).toHaveURL(/\/admin\/users\?q=sari$/);
	await expect(page.getByRole('row')).toHaveCount(2);
	await page.getByRole('link', { name: 'Sari Lestari' }).click();
	await expect(page.getByRole('heading', { name: 'Sari Lestari', level: 1 })).toBeVisible();

	await page.getByRole('button', { name: 'Disable' }).click();
	const dialog = page.getByRole('dialog');
	const confirm = dialog.getByRole('button', { name: 'Disable' });
	await dialog.getByLabel('Reason (kept in the audit log)').fill('Spam sign-ups');
	await expect(confirm).toBeDisabled();
	await dialog.getByLabel(/^Type sari@example\.com/).fill('sari@example.com');
	await confirm.click();
	await expect(page.getByText('Sari Lestari is disabled.')).toBeVisible();
	await expect(page.getByText('Signed in sessions: 0')).toBeVisible();

	await page.getByRole('button', { name: 'Enable' }).click();
	await page.getByRole('dialog').getByLabel('Reason (kept in the audit log)').fill('Cleared');
	await page.getByRole('dialog').getByRole('button', { name: 'Enable' }).click();
	await expect(page.getByText('Sari Lestari is enabled.')).toBeVisible();

	// Operators (yourself included) have no Disable: the role is revoked first.
	await page.goto('/admin/users?state=operator');
	await page.getByRole('link', { name: 'Rani Wijaya' }).click();
	await expect(page.getByRole('heading', { name: 'Rani Wijaya', level: 1 })).toBeVisible();
	await expect(page.getByRole('button', { name: 'Disable' })).toHaveCount(0);

	// Both changes are in the instance audit log with their reason.
	await page.goto('/servers/audit');
	await expect(page.getByText('Enabled an account').first()).toBeVisible();
	expect(problems).toEqual([]);
});

test('operators suspend a project with its typed ref and see what runs where', async ({ page }) => {
	const problems = watch(page);
	await page.goto(DEMO_CLOUD);
	await expect(page).toHaveURL(/\/w\/acme$/);
	await page.goto('/admin/projects');
	await expect(page.getByRole('heading', { name: 'Projects', level: 1 })).toBeVisible();

	await page.locator('tbody tr a').first().click();
	await expect(page).toHaveURL(/\/admin\/projects\/[^/]+$/);
	const ref = (await page.locator('dd.font-mono').first().textContent())!.trim();
	await page.getByRole('button', { name: 'Suspend' }).click();
	const dialog = page.getByRole('dialog');
	await dialog.getByLabel('Reason (kept in the audit log)').fill('Unpaid');
	await dialog.getByLabel(/^Type /).fill(ref.toUpperCase());
	await expect(dialog.getByRole('button', { name: 'Suspend' })).toBeDisabled();
	await dialog.getByLabel(/^Type /).fill(ref);
	await dialog.getByRole('button', { name: 'Suspend' }).click();
	await expect(page.getByText(/is suspended\.$/)).toBeVisible();
	await expect(page.getByRole('button', { name: 'Resume' })).toBeVisible();

	await page.goto('/admin/projects?state=suspended');
	await expect(page.locator('tbody tr')).toHaveCount(1);

	// Compute: every service and database with the server it runs on, filtered by type.
	await page.goto('/admin/compute?kind=database');
	await expect(page.locator('tbody tr').first()).toBeVisible();
	await expect(page.locator('tbody').getByText('Service', { exact: true })).toHaveCount(0);
	expect(problems).toEqual([]);
});

test('someone who is not an operator gets not found', async ({ page }) => {
	await page.goto(DEMO_CLOUD);
	await expect(page).toHaveURL(/\/w\/acme$/);
	await page.getByRole('button', { name: /^Account menu/ }).click();
	await page.getByRole('menuitem', { name: 'Sign out' }).click();
	await page.getByLabel('Email').fill('sari@example.com');
	await page.getByLabel('Password', { exact: true }).fill('password1234');
	await page.getByRole('button', { name: 'Sign in' }).click();
	await expect(page).not.toHaveURL(/\/login/);
	for (const path of [
		'/admin/workspaces',
		'/admin/users',
		'/admin/projects',
		'/admin/subscriptions',
		'/admin/approvals',
		'/admin/payments',
		'/admin/invoices',
		'/admin/plans',
		'/admin/compute'
	]) {
		await page.goto(path);
		await expect(page.getByRole('navigation', { name: 'Admin console navigation' })).toHaveCount(0);
		await expect(page.getByText(/not found/i).first()).toBeVisible();
	}
});

test('operators see a workspace with its money, change its plan and void an invoice', async ({
	page
}) => {
	const problems = watch(page);
	await page.goto(DEMO_CLOUD);
	await expect(page).toHaveURL(/\/w\/acme$/);

	// The console opens on the workspaces; search matches the owner's email too.
	await page.goto('/admin');
	await expect(page).toHaveURL(/\/admin\/workspaces$/);
	await page.getByRole('searchbox', { name: 'Search' }).fill('ayu@');
	await expect(page.locator('tbody tr')).toHaveCount(1);
	await page.getByRole('link', { name: 'Warung Digital' }).click();
	await expect(page.getByRole('heading', { name: 'Warung Digital', level: 1 })).toBeVisible();
	await expect(page.getByRole('link', { name: /Ayu Kartika/ })).toBeVisible();
	await expect(page.getByText('paid twice, kept as credit')).toBeVisible();

	// A plan change needs the workspace's slug typed.
	await page.getByRole('combobox', { name: 'New plan' }).click();
	await page.getByRole('option', { name: 'Team' }).click();
	await page.getByRole('button', { name: 'Change plan' }).click();
	const dialog = page.getByRole('dialog');
	const confirm = dialog.getByRole('button', { name: 'Change plan' });
	await expect(confirm).toBeDisabled();
	await dialog.getByLabel(/^Type /).fill('warung-digital');
	await confirm.click();
	await expect(page.getByText('Warung Digital is on Team now.')).toBeVisible();

	// Money: renewals due include the one in grace; expired payments; plans.
	await page.goto('/admin/subscriptions?view=renewal_due');
	await expect(page.getByRole('link', { name: 'Toko Batik Nusantara' })).toBeVisible();
	await expect(page.getByRole('link', { name: 'Warung Digital' })).toBeVisible();
	await expect(page.getByRole('link', { name: 'Bank Mitra' })).toHaveCount(0);
	await page.goto('/admin/payments?status=expired');
	await expect(page.locator('tbody tr')).toHaveCount(1);
	await expect(page.getByRole('link', { name: 'Klinik Sehat' })).toBeVisible();
	await page.goto('/admin/plans');
	await expect(page.locator('tbody tr')).toHaveCount(4);

	// Voiding an open invoice needs its number typed and a reason.
	await page.goto('/admin/invoices?q=batik');
	const row = page.locator('tbody tr');
	await expect(row).toHaveCount(1);
	const number = (await row.locator('td').first().textContent())!.trim();
	await row.getByRole('button', { name: 'Void' }).click();
	await dialog.getByLabel('Reason (kept in the audit log)').fill('Billed twice by mistake');
	await dialog.getByLabel(/^Type /).fill(number);
	await dialog.getByRole('button', { name: 'Void' }).click();
	await expect(page.getByText(`Invoice ${number} is void.`)).toBeVisible();
	await expect(row.getByText('Void', { exact: true })).toBeVisible();
	await expect(row.getByRole('button', { name: 'Void' })).toHaveCount(0);
	expect(problems).toEqual([]);
});

test('operators review manual transfers: the proof, then approve or reject', async ({ page }) => {
	const problems = watch(page);
	await page.goto(DEMO_CLOUD);
	await expect(page).toHaveURL(/\/w\/acme$/);

	// The queue holds the transfers with a proof, in their own currency.
	await page.goto('/admin/approvals');
	const rows = page.locator('tbody tr');
	await expect(rows).toHaveCount(2);
	await expect(rows.filter({ hasText: 'Nordlys Studio' })).toContainText('$10');
	await expect(rows.filter({ hasText: 'Toko Batik Nusantara' })).toContainText('Rp');

	// Approving the add-on: the page the Telegram message links to, with the proof.
	await rows.filter({ hasText: 'Nordlys Studio' }).getByRole('link', { name: 'Add-on' }).click();
	await expect(page).toHaveURL(/\/admin\/payments\/[^/]+$/);
	await expect(page.getByRole('img', { name: /PAY-/ })).toBeVisible();
	await page.getByRole('button', { name: 'Approve' }).click();
	await page.getByRole('alertdialog').getByRole('button', { name: 'Approve' }).click();
	await expect(page.getByText(/^\$10(\.00)? from Nordlys Studio is approved\.$/)).toBeVisible();
	await expect(page.getByRole('button', { name: 'Approve' })).toHaveCount(0);

	// Rejecting needs a reason. The Telegram message's Reject button opens the dialog at once.
	await page.goto('/admin/approvals');
	await expect(rows).toHaveCount(1);
	await rows.getByRole('link', { name: 'Renewal' }).click();
	await expect(page).toHaveURL(/\/admin\/payments\/[^/]+$/);
	await page.goto(page.url() + '?review=reject');
	const dialog = page.getByRole('dialog');
	await expect(dialog.getByRole('button', { name: 'Reject' })).toBeDisabled();
	await dialog.getByLabel('Reason (kept in the audit log)').fill('No transfer in the account');
	await dialog.getByRole('button', { name: 'Reject' }).click();
	await expect(page.getByText(/from Toko Batik Nusantara is rejected\.$/)).toBeVisible();
	await page.goto('/admin/approvals');
	await expect(page.getByText('No payment waits for review.')).toBeVisible();

	await page.goto('/servers/audit');
	await expect(page.getByText('Rejected a payment').first()).toBeVisible();
	expect(problems).toEqual([]);
});
