import AxeBuilder from '@axe-core/playwright';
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

/** WCAG 2.2 AA violations inside `scope`, as "rule: target" lines. */
async function axe(page: Page, scope: string): Promise<string[]> {
	const results = await new AxeBuilder({ page })
		.include(scope)
		.withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
		.analyze();
	return results.violations.flatMap((violation) =>
		violation.nodes.map((node) => `${violation.id}: ${node.target.join(' ')}`)
	);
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
	const chart = page.getByRole('slider', { name: 'Paid per day' });
	await expect(chart).toHaveAttribute('aria-valuetext', /: Rp/);
	const latest = await chart.getAttribute('aria-valuetext');
	await chart.focus();
	await page.keyboard.press('Home');
	await expect(chart).toHaveAttribute('aria-valuenow', '0');
	await expect(chart).not.toHaveAttribute('aria-valuetext', latest ?? '');
	await page.getByRole('button', { name: 'Table' }).click();
	await expect(page.getByRole('columnheader', { name: 'Paid per day' })).toBeVisible();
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

	// The customer's proof is shown in the page: fetched through the API, never from another origin.
	await dialog.getByRole('button', { name: 'View proof' }).click();
	const proof = dialog.getByRole('img', { name: `Proof of transfer for ${reference}` });
	await expect(proof).toHaveAttribute('src', /^blob:/);
	await expect.poll(() => proof.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBe(240);
	await expect(dialog.getByRole('link', { name: 'Download' })).toHaveAttribute(
		'download',
		`proof-${reference}.png`
	);
	await dialog.getByRole('button', { name: 'Hide proof' }).click();
	await expect(proof).toHaveCount(0);
	await dialog.getByRole('button', { name: 'Mark as paid' }).click();
	await expect(dialog).toHaveCount(0);
	await expect(waiting).toHaveCount(2);
	await expect(tabs(page).getByRole('link', { name: 'Payments' })).toContainText('2');

	// The payment itself tells the whole story, and a refund made elsewhere is recorded on it.
	await page.getByRole('combobox', { name: 'Status' }).click();
	await page.getByRole('option', { name: 'Paid', exact: true }).click();
	await page.getByRole('searchbox', { name: 'Search reference or email' }).fill(reference ?? '');
	await expect(page.locator('tbody tr')).toHaveCount(1);
	await page.getByRole('link', { name: `Open ${reference}` }).click();
	const sheet = page.getByRole('complementary', { name: 'Details' });
	await expect(sheet.getByRole('heading', { name: reference ?? '' })).toBeVisible();
	await expect(sheet).toContainText('Marked as paid by Rani');
	await expect(sheet.getByRole('list', { name: 'Timeline' }).getByRole('listitem')).toHaveCount(3);
	await sheet.getByRole('button', { name: 'View proof' }).click();
	const shown = sheet.getByRole('img', { name: `Proof of transfer for ${reference}` });
	await expect.poll(() => shown.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBe(240);
	expect(await axe(page, '.inspector')).toEqual([]);
	await sheet.getByRole('button', { name: 'Record a refund' }).click();
	await sheet.getByLabel('Amount').fill('900.000');
	await sheet.getByLabel('Reason').fill('Order canceled');
	await sheet.getByRole('button', { name: 'Record a refund' }).click();
	await expect(sheet.getByText('Enter a whole amount up to')).toBeVisible();
	await sheet.getByLabel('Amount').fill('40.000');
	await sheet.getByRole('button', { name: 'Record a refund' }).click();
	await expect(page.getByText(`Refund of ${reference} recorded`)).toBeVisible();
	await expect(sheet).toContainText('Partly refunded');
	await expect(sheet.getByRole('list', { name: 'Timeline' }).getByRole('listitem')).toHaveCount(4);

	expect(problems).toEqual([]);
});

test('billing: what the backend was told, products by key, edit and delete', async ({ page }) => {
	// Many steps on one page: under a loaded machine the default 30 s is not enough.
	test.setTimeout(60_000);
	const problems = watch(page);
	await openBilling(page, 'Storefront');

	// A paid payment shows what the project's backend was told.
	await tabs(page).getByRole('link', { name: 'Payments' }).click();
	await page.getByRole('combobox', { name: 'Status' }).click();
	await page.getByRole('option', { name: 'Paid', exact: true }).click();
	await expect(page.locator('tbody tr').first()).toContainText('Paid');
	await page
		.locator('tbody tr')
		.first()
		.getByRole('link', { name: /^Open SF-/ })
		.click();
	const sheet = page.getByRole('complementary', { name: 'Details' });
	await expect(page).toHaveURL(/[?&]open=/);
	await expect(
		sheet.getByRole('list', { name: 'Sent to your backend' }).getByRole('listitem')
	).toContainText('payment.paid');
	await page.keyboard.press('Escape');
	await expect(sheet).toHaveCount(0);

	// Products: the key is what the project's code names; it follows the name until typed.
	await tabs(page).getByRole('link', { name: 'Products' }).click();
	await page.getByRole('button', { name: 'Add product' }).click();
	const dialog = page.getByRole('dialog', { name: 'Add product' });
	const add = dialog.getByRole('button', { name: 'Add product' });
	await dialog.getByLabel('Name').fill('Team plan');
	await expect(dialog.getByLabel('Key')).toHaveValue('team_plan');
	await dialog.getByLabel('Key').fill('pro_monthly');
	await dialog.getByLabel('Price (IDR)').fill('0');
	await add.click();
	await expect(dialog.getByText('Enter a whole amount of at least')).toBeVisible();
	await dialog.getByLabel('Price (IDR)').fill('249.000');
	await dialog.getByRole('combobox', { name: 'Type' }).click();
	await page.getByRole('option', { name: 'Subscription' }).click();
	await dialog.getByLabel('Access it grants').fill('team');
	await add.click();
	await expect(dialog.getByText('A product with this key exists.')).toBeVisible();
	await dialog.getByLabel('Key').fill('team_monthly');
	await add.click();
	await expect(dialog).toHaveCount(0);
	const row = page.getByRole('row').filter({ hasText: 'Team plan' });
	await expect(row).toContainText('249,000 / month');
	await expect(row).toContainText('team_monthly');
	// A new price applies from now on; key and type stay.
	await row.getByRole('button', { name: 'Edit Team plan' }).click();
	const edit = page.getByRole('dialog', { name: 'Edit product' });
	await expect(edit.getByLabel('Key')).toBeDisabled();
	await edit.getByLabel('Price (IDR)').fill('299.000');
	await edit.getByRole('button', { name: 'Save' }).click();
	await expect(edit).toHaveCount(0);
	await expect(row).toContainText('299,000 / month');
	const onSale = page.getByRole('switch', { name: 'Team plan: on sale' });
	await expect(onSale).toBeChecked();
	await onSale.click();
	await expect(onSale).not.toBeChecked();
	await expect(page.getByText('Team plan is no longer on sale')).toBeVisible();
	await row.getByRole('button', { name: 'Delete Team plan' }).click();
	await page
		.getByRole('alertdialog', { name: 'Delete Team plan?' })
		.getByRole('button', { name: 'Delete' })
		.click();
	await expect(row).toHaveCount(0);

	expect(problems).toEqual([]);
});

test('billing: providers inherited from the workspace, a refused key, settings', async ({
	page
}) => {
	const problems = watch(page);
	await openBilling(page, 'Storefront');

	// Provider: the project follows the workspace until it has a connection of its own.
	await tabs(page).getByRole('link', { name: 'Provider' }).click();
	const inUse = page.getByRole('region', { name: 'In use for Live payments' });
	await expect(inUse).toContainText('From the workspace');
	await expect(inUse.getByRole('listitem').filter({ hasText: 'QRIS' })).toContainText('Midtrans');
	// The radios are visually hidden inside their labels: people click the label.
	const provider = (name: string) => page.locator('label').filter({ hasText: name });
	await provider('Xendit').click();
	await expect(page.getByRole('radio', { name: 'Xendit' })).toBeChecked();
	await page.getByRole('button', { name: 'Connect' }).click();
	await expect(page.getByText('Required').first()).toBeVisible();
	// The provider is asked before anything is stored.
	await page.locator('#credential-secret_key').fill('xnd_invalid_key');
	await page.locator('#credential-callback_token').fill('token-from-xendit');
	await page.getByRole('button', { name: 'Connect' }).click();
	await expect(page.getByText('Xendit refused these credentials.')).toBeVisible();
	await provider('Bank transfer').click();
	await page.getByLabel('Bank', { exact: true }).fill('BCA');
	await page.getByLabel('Account number').fill('1234567890');
	await page.getByLabel('Account holder').fill('PT Toko Kita');
	await page.getByRole('button', { name: 'Connect' }).click();
	const own = page.getByRole('region', { name: "This project's providers" });
	await expect(own).toContainText('Bank transfer');
	await expect(own).toContainText('1234567890');
	await expect(inUse).not.toContainText('From the workspace');
	await expect(inUse.getByRole('listitem')).toHaveCount(1);
	// Removing it asks first, names both, and the workspace's providers apply again.
	await own.getByRole('button', { name: 'Remove Bank transfer (Live)' }).click();
	await page
		.getByRole('alertdialog', { name: 'Remove Bank transfer (Live) from Storefront?' })
		.getByRole('button', { name: 'Remove' })
		.click();
	await expect(inUse).toContainText('From the workspace');

	// Settings: the seller on receipts; the prefix is fixed once there are payments.
	await tabs(page).getByRole('link', { name: 'Settings' }).click();
	await expect(page.getByLabel('Seller name')).toHaveValue('PT Acme Niaga');
	await expect(page.getByLabel('Reference prefix')).toHaveAttribute('readonly', '');
	await expect(page.getByLabel('Currency')).toHaveAttribute('readonly', '');
	await expect(page.getByText('Fixed once the project has payments.')).toHaveCount(2);
	await page.getByLabel('Receipt footer').fill('Thank you for your order');
	await page.getByRole('button', { name: 'Save' }).click();
	await expect(page.getByText('Billing settings saved')).toBeVisible();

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

	// Canceling stops the reminders; it names the plan and the person.
	const ending = await rows.count();
	await rows
		.first()
		.getByRole('button', { name: /^Cancel the subscription of / })
		.click();
	await page
		.getByRole('alertdialog', { name: /^Cancel .+ for .+@example\.com\?$/ })
		.getByRole('button', { name: 'Cancel', exact: true })
		.last()
		.click();
	await expect(page.getByText('Subscription canceled')).toBeVisible();
	await expect.poll(() => rows.count()).toBe(ending - 1);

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

test('workspace billing: revenue by project, default providers that projects inherit', async ({
	page
}) => {
	const problems = watch(page);
	await page.goto('/?mock=demo');
	await expect(page).toHaveURL(/\/w\/acme$/);
	await page
		.getByRole('navigation', { name: 'Workspace navigation' })
		.getByRole('link', { name: 'Payments' })
		.click();
	await expect(page.getByRole('heading', { name: 'Payments', level: 1 })).toBeVisible();

	// One row per project that sells, most revenue first; transfers to review link to the list.
	const revenue = page.getByRole('region', { name: 'Revenue' });
	await expect(revenue.getByText('Last 30 days (IDR)')).toBeVisible();
	const rows = revenue.locator('tbody tr');
	await expect(rows).toHaveCount(2);
	await expect(rows.filter({ hasText: 'Checkout' }).getByRole('link').last()).toHaveAccessibleName(
		'3 bank transfers to review in Checkout'
	);

	// The workspace's defaults: Midtrans for live and test. Removing one names the workspace.
	const defaults = page.getByRole('region', { name: 'Default providers' });
	const list = defaults.getByRole('list', { name: 'Providers' }).getByRole('listitem');
	await expect(list).toHaveCount(2);
	await defaults.getByRole('button', { name: 'Remove Midtrans (Test)' }).click();
	await page
		.getByRole('alertdialog', { name: 'Remove Midtrans (Test) from Acme?' })
		.getByRole('button', { name: 'Remove' })
		.click();
	await expect(list).toHaveCount(1);

	// A project without providers of its own shows what it inherits.
	await rows.filter({ hasText: 'Storefront' }).getByRole('link', { name: 'Storefront' }).click();
	await expect(page).toHaveURL(/\/billing$/);
	await tabs(page).getByRole('link', { name: 'Provider' }).click();
	await expect(page.getByRole('region', { name: 'In use for Live payments' })).toContainText(
		'From the workspace'
	);

	expect(problems).toEqual([]);
});
