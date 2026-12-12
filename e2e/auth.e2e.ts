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

/** Signs in to the demo (Rani: owner) and opens Storefront's Auth pillar. */
async function openAuth(page: Page): Promise<void> {
	await page.goto('/?mock=demo');
	await expect(page).toHaveURL(/\/w\/acme$/);
	await page.goto('/w/acme/projects');
	await page.getByRole('link', { name: 'Storefront', exact: true }).first().click();
	await expect(page).toHaveURL(/\/p\/[^/]+$/);
	await page
		.getByRole('navigation', { name: 'Project navigation' })
		.getByRole('link', { name: 'Auth' })
		.click();
	await expect(page.getByRole('heading', { name: 'Auth', level: 1 })).toBeVisible();
}

const tabs = (page: Page) => page.getByRole('navigation', { name: 'Auth' });

test('auth: find a user, ban and lift the ban, delete by typing the email', async ({ page }) => {
	const problems = watch(page);
	await openAuth(page);

	// Someone who is not banned; the email is in the name of the row's menu.
	const menu = page
		.getByRole('row')
		.filter({ hasNotText: 'Banned' })
		.getByRole('button', { name: /^Actions: / })
		.first();
	const email = ((await menu.getAttribute('aria-label')) ?? '').replace('Actions: ', '');
	expect(email).toContain('@example.com');

	// Search narrows the list to that person.
	await page.getByRole('searchbox', { name: 'Search name or email' }).fill(email);
	const row = page.getByRole('row').filter({ hasText: email });
	await expect(row).toHaveCount(1);
	await expect(page.getByRole('button', { name: /^Actions: / })).toHaveCount(1);

	// Ban asks first and names the person.
	await row.getByRole('button', { name: `Actions: ${email}` }).click();
	await page.getByRole('menuitem', { name: 'Ban' }).click();
	const ban = page.getByRole('alertdialog', { name: `Ban ${email}?` });
	await ban.getByRole('button', { name: 'Ban' }).click();
	await expect(row).toContainText('Banned');
	// Lifting it is harmless and immediate.
	await row.getByRole('button', { name: `Actions: ${email}` }).click();
	await page.getByRole('menuitem', { name: 'Lift ban' }).click();
	await expect(row).not.toContainText('Banned');

	// Deleting erases the person: the email has to be typed.
	await row.getByRole('button', { name: `Actions: ${email}` }).click();
	await page.getByRole('menuitem', { name: 'Delete user' }).click();
	const erase = page.getByRole('dialog', { name: `Delete ${email}?` });
	await expect(erase.getByRole('button', { name: 'Delete user' })).toBeDisabled();
	await erase.getByRole('textbox').fill(email);
	await erase.getByRole('button', { name: 'Delete user' }).click();
	await expect(erase).toHaveCount(0);
	await expect(page.getByText('No users match')).toBeVisible();

	expect(problems).toEqual([]);
});

test('auth: sign-in methods, branding with preview, redirect URLs, attributes', async ({
	page
}) => {
	const problems = watch(page);
	await openAuth(page);
	await tabs(page).getByRole('link', { name: 'Sign-in' }).click();

	// The preview follows the switches.
	const preview = page.locator('figure');
	const method = (name: string) => page.getByRole('switch', { name });
	await expect(preview).toContainText('Email me a code');
	await method('Password').click();
	await expect(method('Password')).toBeChecked();
	await expect(preview).toContainText('Continue');
	// The last way in cannot be turned off.
	await method('Google').click();
	await expect(method('Google')).not.toBeChecked();
	await method('Email code').click();
	await expect(method('Email code')).not.toBeChecked();
	await expect(method('Password')).toBeDisabled();
	await expect(page.getByText('One way to sign in must stay on.')).toBeVisible();
	await method('Google').click();
	await expect(method('Password')).toBeEnabled();

	// Branding is a draft until saved; a wrong colour is caught before sending.
	const save = page.getByRole('button', { name: 'Save' });
	await expect(save).toBeDisabled();
	await page.getByLabel('App name').fill('Toko Kita');
	await expect(preview).toContainText('Sign in to Toko Kita');
	await page.getByLabel('Accent colour').fill('red');
	await save.click();
	await expect(page.getByText('Use a colour like #0a8f88.')).toBeVisible();
	await page.getByLabel('Accent colour').fill('#b4530a');
	await save.click();
	await expect(page.getByText('Saved', { exact: true })).toBeVisible();
	await expect(save).toBeDisabled();

	// Redirect URLs: only real https addresses; removing asks first.
	const redirect = page.getByRole('textbox', { name: 'New redirect URL' });
	await redirect.fill('app.example.com/callback');
	await page.getByRole('button', { name: 'Add', exact: true }).click();
	await expect(page.getByRole('alert').filter({ hasText: 'Enter a full URL' })).toBeVisible();
	await redirect.fill('https://app.example.com/callback');
	await page.getByRole('button', { name: 'Add', exact: true }).click();
	const redirects = page.getByRole('list', { name: 'Redirect URLs' });
	await expect(redirects.getByText('https://app.example.com/callback')).toBeVisible();
	await expect(redirect).toHaveValue('');
	await page.getByRole('button', { name: 'Remove https://app.example.com/callback' }).click();
	await page
		.getByRole('alertdialog', { name: 'Remove https://app.example.com/callback?' })
		.getByRole('button', { name: 'Remove' })
		.click();
	await expect(redirects.getByText('https://app.example.com/callback')).toHaveCount(0);

	// Attributes: the name rule and a taken name are explained on the field.
	await tabs(page).getByRole('link', { name: 'Attributes' }).click();
	await page.getByRole('button', { name: 'Add attribute' }).click();
	const dialog = page.getByRole('dialog', { name: 'Add attribute' });
	const add = dialog.getByRole('button', { name: 'Add attribute' });
	await dialog.getByLabel('Name').fill('Tier!');
	await add.click();
	await expect(dialog.getByText('Lowercase letters, digits and underscores')).toBeVisible();
	await dialog.getByLabel('Name').fill('plan');
	await add.click();
	await expect(dialog.getByText('An attribute with this name exists.')).toBeVisible();
	await dialog.getByLabel('Name').fill('tier');
	await dialog.getByRole('switch', { name: 'Include in the session' }).click();
	// A choice needs its choices; the default is one of them.
	await dialog.getByRole('combobox', { name: 'Type' }).click();
	await page.getByRole('option', { name: 'Choice' }).click();
	await add.click();
	await expect(dialog.getByText('Add at least one choice.')).toBeVisible();
	await dialog.getByLabel('Choices').fill('bronze, silver, gold');
	await dialog.getByRole('combobox', { name: 'Default' }).click();
	await page.getByRole('option', { name: 'silver' }).click();
	await add.click();
	await expect(dialog).toHaveCount(0);
	const created = page.getByRole('row').filter({ hasText: 'tier' });
	await expect(created).toContainText('This project');
	await expect(created).toContainText('bronze, silver, gold');
	await expect(created.getByRole('cell', { name: 'silver', exact: true })).toBeVisible();
	await created.getByRole('button', { name: 'Delete tier' }).click();
	await page
		.getByRole('alertdialog', { name: 'Delete tier?' })
		.getByRole('button', { name: 'Delete' })
		.click();
	await expect(created).toHaveCount(0);

	expect(problems).toEqual([]);
});

test('auth: filter users by an attribute, open one, change their attributes', async ({ page }) => {
	const problems = watch(page);
	await openAuth(page);
	const rows = page.locator('tbody tr');
	await expect(rows.first()).toBeVisible();
	const everyone = await rows.count();

	// Only the people on the team plan.
	await page.getByRole('combobox', { name: 'Attribute' }).click();
	await page.getByRole('option', { name: 'plan' }).click();
	await page.getByRole('combobox', { name: 'plan is' }).click();
	await page.getByRole('option', { name: 'team' }).click();
	await expect.poll(() => rows.count()).toBeLessThan(everyone);
	const team = await rows.count();
	expect(team).toBeGreaterThan(0);

	// Open the first of them: the page says who they are and where else they sign in.
	const link = rows.first().getByRole('link');
	const name = (await link.textContent())?.trim() ?? '';
	await link.click();
	await expect(page).toHaveURL(/\/auth\/users\/[^/]+$/);
	await expect(page.getByRole('heading', { name, level: 1 })).toBeVisible();
	const attributes = page.getByRole('region', { name: 'Attributes' });
	await expect(attributes.getByRole('combobox', { name: 'plan' })).toHaveText('team');
	await expect(
		page.getByRole('region', { name: 'Projects' }).getByRole('listitem').first()
	).toContainText('Storefront');

	// A value outside the limits is explained on its field and nothing is saved.
	const save = attributes.getByRole('button', { name: 'Save' });
	await expect(save).toBeDisabled();
	const seats = attributes.getByLabel('seats');
	await seats.fill('80');
	await save.click();
	await expect(attributes.getByText('At most 50.')).toBeVisible();
	await seats.fill('12');
	await attributes.getByRole('combobox', { name: 'plan' }).click();
	await page.getByRole('option', { name: 'pro', exact: true }).click();
	await attributes.getByLabel('trial_ends').fill('2027-01-31');
	await save.click();
	await expect(page.getByText('Attributes saved')).toBeVisible();
	await expect(save).toBeDisabled();
	await page.reload();
	await expect(attributes.getByLabel('seats')).toHaveValue('12');
	await expect(attributes.getByLabel('trial_ends')).toHaveValue('2027-01-31');
	await expect(attributes.getByRole('combobox', { name: 'plan' })).toHaveText('pro');

	// Back in the list, the team filter has one person fewer.
	await page.getByRole('link', { name: 'All users' }).click();
	await page.getByRole('combobox', { name: 'Attribute' }).click();
	await page.getByRole('option', { name: 'plan' }).click();
	await page.getByRole('combobox', { name: 'plan is' }).click();
	await page.getByRole('option', { name: 'team' }).click();
	await expect.poll(() => rows.count()).toBe(team - 1);

	// A user that does not exist says so.
	await page.goto(
		page.url().replace(/\/auth.*$/, '/auth/users/00000000-0000-7000-8000-000000000000')
	);
	await expect(page.getByText('This user no longer exists')).toBeVisible();

	expect(problems).toEqual([]);
});
