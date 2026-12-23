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

test('ledgers: totals, entries of one person, adjust with a floor, create and delete', async ({
	page
}) => {
	const problems = watch(page);
	await page.goto('/?mock=demo');
	await expect(page).toHaveURL(/\/w\/acme$/);
	await page
		.getByRole('navigation', { name: 'Workspace navigation' })
		.getByRole('link', { name: 'Ledgers' })
		.click();
	await expect(page.getByRole('heading', { name: 'Ledgers', level: 1 })).toBeVisible();
	const cards = page.getByRole('main').getByRole('listitem');
	await expect(cards).toHaveCount(2);
	await expect(cards.filter({ hasText: 'store_balance' })).toContainText('Checkout');
	await expect(cards.filter({ hasText: 'credits' }).first()).toContainText('All projects');

	// One ledger: who holds what, largest first.
	await page.getByRole('link', { name: 'credits', exact: true }).click();
	await expect(page.getByRole('heading', { name: 'credits', level: 1 })).toBeVisible();
	const rows = page.locator('tbody tr');
	await expect(rows.first()).toContainText('credits');
	const email = (await rows.first().getByRole('cell').first().innerText()).trim();

	// A debit cannot pass the floor; a credit says what the balance becomes.
	await rows
		.first()
		.getByRole('button', { name: `Adjust the balance of ${email}` })
		.click();
	const dialog = page.getByRole('dialog', { name: `Adjust ${email}` });
	await dialog.locator('label').filter({ hasText: 'Deduct' }).click();
	await dialog.getByLabel('Amount (credits)').fill('999.999');
	await dialog.getByLabel('Reason').fill('Goodwill');
	await dialog.getByRole('button', { name: 'Deduct' }).click();
	await expect(dialog.getByText('The balance cannot go below 0 credits.')).toBeVisible();
	await dialog.locator('label').filter({ hasText: 'Add' }).click();
	await dialog.getByLabel('Amount (credits)').fill('250');
	await expect(dialog.getByText(/^New balance: [\d,]+ credits$/)).toBeVisible();
	await dialog.getByRole('button', { name: 'Add', exact: true }).click();
	await expect(dialog).toHaveCount(0);
	await expect(page.getByText(`Balance of ${email} is now`)).toBeVisible();

	// The entry is there, with the reason and who did it.
	await page
		.locator('tbody tr')
		.filter({ hasText: email })
		.getByRole('button', { name: `Entries of ${email}` })
		.click();
	await expect(page.getByText(`Entries of ${email}`)).toBeVisible();
	const newest = page.locator('tbody tr').first();
	await expect(newest).toContainText('Goodwill');
	await expect(newest).toContainText('Rani');
	await expect(newest).toContainText('+250 credits');
	await page.getByRole('button', { name: 'Show all' }).click();
	await expect(page.getByText(`Entries of ${email}`)).toHaveCount(0);

	// A new ledger; one without entries can be deleted, and asks with its name.
	await page.getByRole('link', { name: 'All ledgers' }).click();
	await page.getByRole('button', { name: 'New ledger' }).click();
	const create = page.getByRole('dialog', { name: 'New ledger' });
	await create.getByLabel('Name').fill('Points');
	await create.getByRole('button', { name: 'New ledger' }).click();
	await expect(create.getByText('Lowercase letters, digits and _')).toBeVisible();
	await create.getByLabel('Name').fill('points');
	await create.getByLabel('Unit').fill('pts');
	await create.getByLabel('Decimal places').fill('2');
	await create.getByRole('switch', { name: 'Allow a negative balance' }).click();
	await create.getByLabel('Lowest balance (pts)').fill('50');
	await create.getByRole('button', { name: 'New ledger' }).click();
	await expect(create).toHaveCount(0);
	await expect(cards).toHaveCount(3);
	await expect(cards.filter({ hasText: 'points' })).toContainText('0.00 pts');
	await page.getByRole('link', { name: 'points', exact: true }).click();
	await expect(page.getByRole('main')).toContainText('-50.00 pts');
	await expect(page.getByText('No one has a balance yet')).toBeVisible();
	await page.getByRole('button', { name: 'Delete' }).click();
	await page
		.getByRole('alertdialog', { name: 'Delete the ledger points?' })
		.getByRole('button', { name: 'Delete' })
		.click();
	await expect(page).toHaveURL(/\/ledgers$/);
	await expect(cards).toHaveCount(2);

	expect(problems).toEqual([]);
});

test('a person: access from a subscription, granted and revoked by hand, first credit', async ({
	page
}) => {
	const problems = watch(page);
	await page.goto('/?mock=demo');
	await expect(page).toHaveURL(/\/w\/acme$/);
	await page.goto('/w/acme/projects');
	await page.getByRole('link', { name: 'Storefront', exact: true }).first().click();
	await expect(page).toHaveURL(/\/p\/[^/]+$/);
	await page.goto(`${page.url()}/billing/subscriptions`);
	// A subscriber: what they pay for is their access.
	await page.getByRole('combobox', { name: 'Status' }).click();
	await page.getByRole('option', { name: 'Active', exact: true }).click();
	await expect(page.locator('tbody tr').first()).toContainText('Active');
	await page.locator('tbody tr').first().getByRole('link').click();
	await expect(page).toHaveURL(/\/auth\/users\/[^/]+$/);
	const access = page.getByRole('region', { name: 'Access' });
	const items = access.getByRole('listitem');
	await expect(items.filter({ hasText: 'pro' })).toContainText('Subscription');
	const before = await items.count();

	// Granting asks for a reason; the new line says it was by hand and has no end.
	await access.getByRole('button', { name: 'Grant access' }).click();
	const grant = page.getByRole('dialog', { name: 'Grant access' });
	await grant.getByLabel('Access', { exact: true }).fill('beta');
	await grant.getByRole('button', { name: 'Grant access' }).click();
	await expect(grant.getByText('Required')).toBeVisible();
	await grant.getByLabel('Reason').fill('Early tester');
	await grant.getByRole('button', { name: 'Grant access' }).click();
	await expect(grant).toHaveCount(0);
	const beta = items.filter({ hasText: 'beta' });
	await expect(beta).toContainText('By hand');
	await expect(beta).toContainText('No end');
	await beta.getByRole('button', { name: 'Revoke beta' }).click();
	const revoke = page.getByRole('dialog', { name: /^Revoke beta from .+@example\.com\?$/ });
	await revoke.getByLabel('Reason').fill('Test ended');
	await revoke.getByRole('button', { name: 'Revoke' }).click();
	await expect(revoke).toHaveCount(0);
	await expect(items).toHaveCount(before);

	// Balances: every ledger the project can use, also before the first entry.
	const balances = page.getByRole('region', { name: 'Balances' });
	const credits = balances.getByRole('listitem').filter({ hasText: 'credits' });
	// The row is named by its ledger, so the amount stands without the unit.
	const amount = credits.locator('span.tabular-nums');
	await expect(amount).toHaveText(/^[\d,]+$/);
	const held = Number((await amount.innerText()).replace(/\D/g, ''));
	await credits.getByRole('button', { name: 'Adjust credits' }).click();
	const adjust = page.getByRole('dialog', { name: /^Adjust .+@example\.com$/ });
	await adjust.getByLabel('Amount (credits)').fill('100');
	await adjust.getByLabel('Reason').fill('Welcome gift');
	await adjust.getByRole('button', { name: 'Add', exact: true }).click();
	await expect(adjust).toHaveCount(0);
	await expect(amount).toHaveText((held + 100).toLocaleString('en-US'));

	expect(problems).toEqual([]);
});
