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
		document.addEventListener('securitypolicyviolation', (event) => {
			console.error(`Content Security Policy violation: ${event.violatedDirective}`);
		});
	});
});

/** Signs in to the demo (Rani: owner) and opens a project's Billing pillar. */
async function openBilling(page: Page, project: string): Promise<void> {
	await page.goto('/?mock=demo');
	await expect(page).toHaveURL(/\/w\/acme$/);
	await page.goto('/w/acme/projects');
	await page.getByRole('link', { name: project, exact: true }).first().click();
	await expect(page).toHaveURL(/\/p\/[^/]+$/);
	await page
		.getByRole('navigation', { name: 'Project navigation' })
		.getByRole('link', { name: 'Billing' })
		.click();
	await expect(page.getByRole('heading', { name: 'Billing', level: 1 })).toBeVisible();
}

const tabs = (page: Page) => page.getByRole('navigation', { name: 'Billing' });

test('billing: revenue chart by keyboard and as a table, review a bank transfer', async ({
	page
}) => {
	const problems = watch(page);
	await openBilling(page, 'Checkout');

	// The chart reads point by point with the arrow keys, and is a table on request.
	const chart = page.getByRole('slider', { name: 'Revenue' });
	await expect(chart).toHaveAttribute('aria-valuetext', /: Rp/);
	const latest = await chart.getAttribute('aria-valuetext');
	await chart.focus();
	await page.keyboard.press('Home');
	await expect(chart).toHaveAttribute('aria-valuenow', '0');
	await expect(chart).not.toHaveAttribute('aria-valuetext', latest ?? '');
	await page.getByRole('button', { name: 'Table' }).click();
	await expect(page.getByRole('columnheader', { name: 'Revenue' })).toBeVisible();
	await expect(page.getByRole('row')).toHaveCount(31);
	await page.getByRole('button', { name: 'Chart' }).click();
	await expect(chart).toBeVisible();

	// Transfers waiting for a decision lead the page; "Review" opens exactly those.
	await expect(tabs(page).getByRole('link', { name: 'Payments' })).toContainText('3');
	await page.getByRole('status').filter({ hasText: 'Bank transfers to review: 3' });
	await page.getByRole('button', { name: 'Review', exact: true }).click();
	await expect(page).toHaveURL(/\/billing\/payments$/);
	const waiting = page.getByRole('row').filter({ hasText: 'Needs review' });
	await expect(waiting).toHaveCount(3);
	const reference = (await waiting.first().getByRole('cell').first().innerText()).split('\n')[0];
	expect(reference).toMatch(/^[A-Z]+-\d+$/);

	// The dialog shows what was paid and by whom before anything is decided.
	await waiting
		.first()
		.getByRole('button', { name: `Review ${reference}` })
		.click();
	const dialog = page.getByRole('dialog', { name: `Review ${reference}` });
	await expect(dialog).toContainText('Rp');
	await expect(dialog).toContainText('@example.com');
	await dialog.getByRole('button', { name: 'Mark as paid' }).click();
	await expect(dialog).toHaveCount(0);
	await expect(waiting).toHaveCount(2);
	await expect(tabs(page).getByRole('link', { name: 'Payments' })).toContainText('2');

	// The project's backend was told: the newest webhook is that payment.
	await tabs(page).getByRole('link', { name: 'Webhooks' }).click();
	const newest = page.getByRole('row').nth(1);
	await expect(newest).toContainText('payment.paid');
	await expect(newest).toContainText(reference ?? '');
	await newest.getByRole('button', { name: `Send payment.paid for ${reference} again` }).click();
	await expect(page.getByText('payment.paid sent again')).toBeVisible();

	expect(problems).toEqual([]);
});

test('billing: add a product, take it off sale, change the provider and go back', async ({
	page
}) => {
	const problems = watch(page);
	await openBilling(page, 'Storefront');

	await tabs(page).getByRole('link', { name: 'Products' }).click();
	await page.getByRole('button', { name: 'Add product' }).click();
	const dialog = page.getByRole('dialog', { name: 'Add product' });
	const add = dialog.getByRole('button', { name: 'Add product' });
	await dialog.getByLabel('Name').fill('Team');
	await dialog.getByLabel('Price (IDR)').fill('500');
	await add.click();
	await expect(dialog.getByText('Enter a whole amount of at least')).toBeVisible();
	await dialog.getByLabel('Price (IDR)').fill('249.000');
	await dialog.getByRole('combobox', { name: 'Type' }).click();
	await page.getByRole('option', { name: 'Subscription' }).click();
	await dialog.getByLabel('Access it grants').fill('team');
	await add.click();
	await expect(dialog).toHaveCount(0);
	const row = page.getByRole('row').filter({ hasText: 'Team' });
	await expect(row).toContainText('249,000 / month');
	await expect(row).toContainText('team');
	const onSale = page.getByRole('switch', { name: 'Team: on sale' });
	await expect(onSale).toBeChecked();
	await onSale.click();
	await expect(onSale).not.toBeChecked();
	await expect(page.getByText('Team is no longer on sale')).toBeVisible();

	// Provider: the project follows the workspace until it sets its own.
	await tabs(page).getByRole('link', { name: 'Provider' }).click();
	const current = page.getByRole('region', { name: 'Provider', exact: true });
	await expect(current).toContainText('From the workspace');
	// The radios are visually hidden inside their labels: people click the label.
	const provider = (name: string) => page.locator('label').filter({ hasText: name });
	await provider('Stripe').click();
	await expect(page.getByRole('radio', { name: 'Stripe' })).toBeChecked();
	await page.getByRole('button', { name: 'Connect' }).click();
	await expect(page.getByText('Enter the secret key from your provider.')).toBeVisible();
	await provider('Bank transfer').click();
	await page.getByLabel('Bank', { exact: true }).fill('BCA');
	await page.getByLabel('Account number').fill('1234567890');
	await page.getByLabel('Account holder').fill('PT Toko Kita');
	await page.getByRole('button', { name: 'Connect' }).click();
	await expect(current).toContainText('Bank transfer');
	await expect(current).toContainText('This project');
	await expect(current).toContainText('1234567890');
	// Going back to the workspace's provider asks first and names both.
	await current.getByRole('button', { name: "Use the workspace's provider" }).click();
	await page
		.getByRole('alertdialog', { name: 'Remove Bank transfer from Storefront?' })
		.getByRole('button', { name: 'Remove' })
		.click();
	await expect(current).toContainText('From the workspace');

	expect(problems).toEqual([]);
});

test('billing: subscriptions, soonest to end first, by status, linked to the person', async ({
	page
}) => {
	const problems = watch(page);
	await openBilling(page, 'Storefront');
	await tabs(page).getByRole('link', { name: 'Subscriptions' }).click();
	const rows = page.locator('tbody tr');
	await expect(rows.first()).toBeVisible();
	const all = await rows.count();

	await page.getByRole('combobox', { name: 'Status' }).click();
	await page.getByRole('option', { name: 'Ends soon' }).click();
	await expect.poll(() => rows.count()).toBeLessThan(all);
	for (const row of await rows.all()) {
		await expect(row).toContainText('Ends soon');
		await expect(row).toContainText('Reminder sent');
	}

	// The customer is a person in Auth.
	const customer = rows.first().getByRole('link');
	const email = (await customer.textContent())?.trim() ?? '';
	await customer.click();
	await expect(page).toHaveURL(/\/auth\/users\/[^/]+$/);
	await expect(page.getByRole('main')).toContainText(email);

	// A project that sells no plan has none.
	await openBilling(page, 'Checkout');
	await tabs(page).getByRole('link', { name: 'Subscriptions' }).click();
	await expect(page.getByText('No subscriptions yet')).toBeVisible();

	expect(problems).toEqual([]);
});
