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
	await projectAuth(page);
}

/** Storefront's Auth pillar, in the session that is already open (signing in again resets the demo). */
async function projectAuth(page: Page): Promise<void> {
	await page.goto('/w/acme/projects');
	await page.getByRole('link', { name: 'Storefront', exact: true }).first().click();
	await page.waitForURL(/\/p\/[^/]+$/);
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

	// Ban names the person and wants a reason, which stays with the account.
	await row.getByRole('button', { name: `Actions: ${email}` }).click();
	await page.getByRole('menuitem', { name: 'Ban' }).click();
	const ban = page.getByRole('dialog', { name: `Ban ${email}?` });
	await ban.getByRole('button', { name: 'Ban' }).click();
	await expect(ban.getByText('Required')).toBeVisible();
	await ban.getByLabel('Reason').fill('Card testing');
	await ban.getByRole('button', { name: 'Ban' }).click();
	await expect(ban).toHaveCount(0);
	await expect(row).toContainText('Banned');
	// Lifting it is harmless and immediate.
	await row.getByRole('button', { name: `Actions: ${email}` }).click();
	await page.getByRole('menuitem', { name: 'Lift ban' }).click();
	await expect(row).not.toContainText('Banned');

	// Deleting erases the person: the email has to be typed.
	await row.getByRole('button', { name: `Actions: ${email}` }).click();
	await page.getByRole('menuitem', { name: 'Delete account' }).click();
	const erase = page.getByRole('dialog', { name: `Delete ${email}?` });
	await expect(erase.getByRole('button', { name: 'Delete account' })).toBeDisabled();
	await erase.getByRole('textbox').fill(email);
	await erase.getByRole('button', { name: 'Delete account' }).click();
	await expect(erase).toHaveCount(0);
	await expect(page.getByText('No users match')).toBeVisible();

	expect(problems).toEqual([]);
});

test('auth: every account says its state, and the card and the pager count the same', async ({
	page
}) => {
	const problems = watch(page);
	await openAuth(page);

	// One number from the server: Storefront has 64 accounts, 25 a page.
	const pager = page.getByTestId('table-pager');
	await expect(pager).toContainText('Showing 1–25 of 64');
	await expect(pager).toContainText('Page 1 of 3');
	// Rows past the page stay in the table, hidden.
	const states = page.locator('tbody tr:not([hidden]) [data-testid="account-state"]');
	await expect(states).toHaveCount(25);
	for (const text of await states.allTextContents())
		expect(text.trim()).toMatch(/^(Confirmed|Not confirmed|Anonymous|Banned( until .+)?)$/);

	// The state filter narrows the list, and the count follows it.
	await page.getByRole('combobox', { name: 'Status' }).click();
	await page.getByRole('option', { name: 'Not confirmed' }).click();
	// The server's answer first: the pager counts it, then the rows match.
	await expect(pager).toContainText('Showing 1–7 of 7');
	await expect(pager).toContainText('Page 1 of 1');
	await expect(states).toHaveCount(7);
	for (const text of await states.allTextContents()) expect(text.trim()).toBe('Not confirmed');

	// A ban for a while says until when.
	await page.getByRole('combobox', { name: 'Status' }).click();
	await page.getByRole('option', { name: 'Banned' }).click();
	await expect(states.filter({ hasText: /Banned until / })).toHaveCount(1);

	expect(problems).toEqual([]);
});

test('auth: an account says why it cannot sign in, ends a session, is banned for a week', async ({
	page
}) => {
	const problems = watch(page);
	await openAuth(page);

	// The newest account had its password removed when the address's owner proved it with Google.
	await page.locator('tbody tr').first().getByRole('link').click();
	await page.waitForURL(/\/auth\/users\/[^/]+$/);
	const history = page.getByRole('region', { name: 'History' });
	await expect(history).toContainText(
		'Password removed: the owner of this address proved it with Google'
	);
	await history.getByRole('button', { name: 'Send a password link' }).click();
	await expect(page.getByText(/^A link for a new password went to /)).toBeVisible();
	const ways = page.getByRole('region', { name: 'Ways in' });
	await expect(ways).toContainText('Google');
	await expect(ways).not.toContainText('Password');

	// Sessions one by one.
	const sessions = page.getByRole('region', { name: 'Sessions' });
	const open = await sessions.locator('tbody tr').count();
	if (open > 0) {
		await sessions
			.locator('tbody')
			.getByRole('button', { name: /^Sign out / })
			.first()
			.click();
		await expect(page.getByText(/ signed out$/)).toBeVisible();
		await expect(sessions.locator('tbody tr')).toHaveCount(open - 1);
	}

	// A ban for a week, in this project only; it says until when.
	await page
		.getByRole('region', { name: 'Ban and delete' })
		.getByRole('button', { name: 'Ban' })
		.click();
	const ban = page.getByRole('dialog', { name: /^Ban / });
	await expect(ban).toContainText('cannot sign in to Storefront');
	await ban.getByLabel('Reason').fill('Card testing');
	await expect(ban.getByRole('combobox', { name: 'For' })).toHaveText('7 days');
	await ban.getByRole('button', { name: 'Ban' }).click();
	await expect(ban).toHaveCount(0);
	await expect(page.getByTestId('account-state')).toHaveText(/Banned until /);

	// The account belongs to a person: their page lists every account they have.
	await page.getByRole('link', { name: / in the workspace$/ }).click();
	await page.waitForURL(/\/w\/acme\/users\/[^/]+$/);
	const accounts = page.getByRole('region', { name: 'Accounts' });
	await expect(accounts.getByRole('link', { name: 'Storefront' })).toBeVisible();
	await expect(
		accounts.getByRole('row').filter({ hasText: 'Storefront' }).getByTestId('account-state')
	).toHaveText(/Banned until /);

	expect(problems).toEqual([]);
});

test('auth: the workspace lists its people with the projects they use', async ({ page }) => {
	const problems = watch(page);
	await page.goto('/?mock=demo');
	await expect(page).toHaveURL(/\/w\/acme$/);
	await page
		.getByRole('navigation', { name: 'Workspace navigation' })
		.getByRole('link', { name: 'Users', exact: true })
		.click();
	await expect(page.getByRole('heading', { name: 'Users', level: 1 })).toBeVisible();

	// One count for the card and the pager.
	const pager = page.getByTestId('table-pager');
	await expect(pager).toContainText(/Showing 1–25 of \d+/);
	// Someone with accounts in Storefront and Checkout opens on both.
	const both = page
		.getByTestId('person-projects')
		.filter({ hasText: /Storefront.*Checkout|Checkout.*Storefront/ });
	await page.getByRole('row').filter({ has: both }).first().getByRole('link').click();
	await page.waitForURL(/\/w\/acme\/users\/[^/]+$/);
	const accounts = page.getByRole('region', { name: 'Accounts' });
	await expect(accounts.getByRole('link', { name: 'Checkout' })).toBeVisible();
	expect(await accounts.locator('tbody tr').count()).toBeGreaterThanOrEqual(2);
	// Each account opens on its own project's page, which links back to the person.
	await accounts.getByRole('link', { name: 'Storefront' }).click();
	await page.waitForURL(/\/auth\/users\/[^/]+$/);
	await expect(page.getByTestId('account-state')).toBeVisible();
	await page.getByRole('link', { name: / in the workspace$/ }).click();
	await page.waitForURL(/\/w\/acme\/users\/[^/]+$/);

	// What is theirs in the workspace itself.
	await expect(page.getByRole('region', { name: 'Ways in' })).toBeVisible();
	await expect(page.getByRole('region', { name: 'Shared attributes' })).toBeVisible();
	await expect(page.getByRole('region', { name: 'Sessions' })).toBeVisible();

	// The workspace's ban reaches every account; a project's page cannot lift it.
	await page
		.getByRole('region', { name: 'Ban and delete' })
		.getByRole('button', { name: 'Ban in every project' })
		.click();
	const ban = page.getByRole('dialog', { name: /^Ban / });
	await expect(ban).toContainText('including ones they join later');
	await ban.getByLabel('Reason').fill('Chargebacks');
	await ban.getByRole('button', { name: 'Ban' }).click();
	await expect(ban).toHaveCount(0);
	await expect(page.getByTestId('person-state')).toHaveText(/Banned in every project/);
	const states = page.getByRole('region', { name: 'Accounts' }).getByTestId('account-state');
	await expect(states.filter({ hasText: 'Banned in every project' })).toHaveCount(
		await states.count()
	);
	await page
		.getByRole('region', { name: 'Accounts' })
		.getByRole('link', { name: 'Checkout' })
		.click();
	await page.waitForURL(/\/auth\/users\/[^/]+$/);
	await expect(page.getByTestId('account-state')).toHaveText(/Banned in every project/);
	const last = page.getByRole('region', { name: 'Ban and delete' });
	await expect(last.getByRole('button', { name: 'Lift ban', exact: true })).toHaveCount(0);
	await expect(last.getByRole('button', { name: 'Ban', exact: true })).toHaveCount(0);

	expect(problems).toEqual([]);
});

test('auth: a server without the list of people links to no page of theirs', async ({ page }) => {
	const problems = watch(page);
	await page.goto('/?mock=demo');
	await expect(page).toHaveURL(/\/w\/acme$/);
	await page.evaluate(() => sessionStorage.setItem('oxarium-mock-people', '0'));
	await openAuth(page);
	await page.getByRole('row').nth(1).getByRole('link').first().click();
	await page.waitForURL(/\/auth\/users\/[^/]+$/);
	await expect(page.getByTestId('account-state')).toBeVisible();
	await expect(page.getByText(/^\d+ accounts? in the workspace$/)).toBeVisible();
	await expect(page.getByRole('link', { name: / in the workspace$/ })).toHaveCount(0);
	expect(problems).toEqual([]);
});

test('auth: an admin resets the second step of somebody who lost their phone', async ({ page }) => {
	const problems = watch(page);
	await openAuth(page);
	await page.getByRole('row').nth(4).getByRole('link').first().click();
	await page.waitForURL(/\/auth\/users\/[^/]+$/);
	const step = page.getByRole('region', { name: 'Second step' });
	await expect(step.getByTestId('second-step')).toHaveCount(2);
	await expect(step).toContainText('8 left');
	await page.getByRole('button', { name: 'Reset second step and passkeys' }).click();
	const dialog = page.getByRole('alertdialog', { name: /^Reset the second step of / });
	await expect(dialog).toContainText('They get an email about it.');
	await dialog.getByRole('button', { name: 'Reset' }).click();
	await expect(page.getByText(/^Second step of .+ reset$/)).toBeVisible();
	await expect(step).toHaveCount(0);
	await expect(page.getByRole('region', { name: 'Ways in' })).not.toContainText('Passkey');
	await expect(page.getByText('Not signed in anywhere')).toBeVisible();
	expect(problems).toEqual([]);
});

test("auth: what the owner called not theirs, and the app that may be a stranger's", async ({
	page
}) => {
	const problems = watch(page);
	await openAuth(page);
	await page.getByRole('row').nth(4).getByRole('link').first().click();
	await page.waitForURL(/\/auth\/users\/[^/]+$/);
	const history = page.getByRole('region', { name: 'History' });
	const said = history.getByRole('row', { name: /Reported “That was not me”: password changed, / });
	await expect(said).toHaveCount(1);
	// Of what came after that change only the authenticator app is left, and it says so.
	const step = page.getByRole('region', { name: 'Second step' });
	const mark = 'Added since the change they reported';
	await expect(step.getByTestId('second-step').filter({ hasText: mark })).toHaveCount(1);
	await expect(step.getByTestId('second-step').filter({ hasText: mark })).toContainText(
		'Authenticator app'
	);
	await page.getByRole('button', { name: 'Reset second step and passkeys' }).click();
	await page.getByRole('alertdialog').getByRole('button', { name: 'Reset' }).click();
	await expect(step).toHaveCount(0);
	await expect(said).toHaveCount(1);
	expect(problems).toEqual([]);
});

test('auth: passkeys in the app, and on the sign-in page', async ({ page }) => {
	const problems = watch(page);
	await openAuth(page);
	await tabs(page).getByRole('link', { name: 'Sign-up' }).click();

	// Bound to one of the project's domains, which is chosen as they are switched on.
	const card = page.getByRole('region', { name: 'Passkeys in your app' });
	const own = card.getByRole('switch', { name: 'Sign in with a passkey' });
	await expect(own).not.toBeChecked();
	await expect(card.getByLabel('Domain')).toHaveText('toko.example.com');
	await own.click();
	await expect(own).toBeChecked();

	// Another domain stops the ones before: it says so first, and how many afterwards.
	await card.getByLabel('Domain').click();
	await page.getByRole('option', { name: /^storefront\./ }).click();
	const move = page.getByRole('alertdialog', { name: /^Move passkeys to storefront\./ });
	await expect(move).toContainText('Passkeys added on toko.example.com stop working.');
	await move.getByRole('button', { name: 'Change domain' }).click();
	await expect(page.getByText(/^Saved\. \d+ passkeys stopped working\.$/)).toBeVisible();
	await expect(card.getByLabel('Domain')).toHaveText(/^storefront\./);

	// The sign-in page has a switch of its own, in the workspace.
	await page.getByRole('link', { name: 'Set up in the workspace' }).first().click();
	const row = page.getByTestId('way-passkey');
	await expect(row).toContainText('Off');
	await row.getByRole('button', { name: 'Set up Passkey' }).click();
	const form = page.getByRole('dialog', { name: 'Passkey' });
	await form.getByRole('switch').click();
	await form.getByRole('button', { name: 'Save' }).click();
	await expect(row).toContainText('On');
	expect(problems).toEqual([]);
});

test('auth: sign-in methods, branding with preview, redirect URLs, secret key', async ({
	page
}) => {
	const problems = watch(page);
	await openAuth(page);
	await tabs(page).getByRole('link', { name: 'Sign-up' }).click();

	// Sign-up: open, and the address confirmed first, until someone changes it.
	await expect(page.getByRole('heading', { name: 'Sign-up', level: 2 })).toBeVisible();
	const method = (name: string) => page.getByRole('switch', { name, exact: true });
	const accounts = page.getByLabel('New accounts');
	await expect(accounts).toHaveText('Workspace rule: anyone');
	await expect(method('Confirm the email address first')).toBeChecked();
	await accounts.click();
	await page.getByRole('option', { name: 'Closed' }).click();
	await expect(accounts).toHaveText('Closed');
	await accounts.click();
	await page.getByRole('option', { name: 'Workspace rule' }).click();
	await expect(accounts).toHaveText('Workspace rule: anyone');
	await method('Anonymous sign-in').click();
	await expect(method('Anonymous sign-in')).toBeChecked();

	// The workspace decides which ways exist; a project may hide some of them.
	await expect(page.getByText('Off for the workspace')).toHaveCount(2);
	await expect(method('Password')).toHaveCount(0);
	// The last way in cannot be turned off.
	await method('Google').click();
	await expect(method('Google')).not.toBeChecked();
	await expect(method('Email code')).toBeDisabled();
	await expect(page.getByText('One way to sign in must stay on.')).toBeVisible();

	// The sign-in page's picture follows.
	await tabs(page).getByRole('link', { name: 'Sign-in' }).click();
	const preview = page.locator('figure');
	await expect(preview).toContainText('Email me a code');
	await expect(preview).not.toContainText('Continue with Google');
	await tabs(page).getByRole('link', { name: 'Sign-up' }).click();
	await method('Google').click();
	await expect(method('Email code')).toBeEnabled();
	await tabs(page).getByRole('link', { name: 'Sign-in' }).click();
	await expect(preview).toContainText('Continue with Google');

	// Branding is a draft until saved; a wrong colour is caught before sending.
	const save = page.getByRole('button', { name: 'Save' });
	await expect(save).toBeDisabled();
	await page.getByLabel('App name').fill('Toko Kita');
	await expect(preview).toContainText('Sign in to Toko Kita');
	await page.getByLabel('Accent colour').fill('red');
	await save.click();
	await expect(page.getByText('Use a colour like #0a8f88.')).toBeVisible();
	await page.getByLabel('Accent colour').fill('#b4530a');
	await page.getByLabel('Privacy URL').fill('http://toko.example.com/privacy');
	await save.click();
	await expect(page.getByText('Enter an https:// URL.')).toBeVisible();
	await page.getByLabel('Privacy URL').fill('https://toko.example.com/privacy');
	await save.click();
	await expect(page.getByText('Saved', { exact: true })).toBeVisible();
	await expect(save).toBeDisabled();

	// What an app outside sets as OXARIUM_SIGN_IN_URL: the page's address without its path.
	const signInUrl = page.locator('dl > div').filter({ hasText: 'Sign-in URL' });
	await expect(signInUrl.locator('dd')).toHaveText(/^\s*https:\/\/acme\.auth\.[^/]+$/);
	await expect(signInUrl.getByRole('button', { name: 'Copy: Sign-in URL' })).toBeVisible();

	// Redirect URLs: the project's own hostnames are there already; others are typed in.
	await expect(
		page.getByRole('list', { name: 'Redirect URLs' }).getByText('Automatic').first()
	).toBeVisible();
	const redirect = page.getByRole('textbox', { name: 'New redirect URL' });
	await redirect.fill('app.example.com/callback');
	const addUrl = page.getByRole('button', { name: 'Add', exact: true }).first();
	await addUrl.click();
	await expect(page.getByRole('alert').filter({ hasText: 'Enter a full URL' })).toBeVisible();
	await redirect.fill('https://app.example.com/callback');
	await addUrl.click();
	const redirects = page.getByRole('list', { name: 'Redirect URLs' });
	await expect(redirects.getByText('https://app.example.com/callback')).toBeVisible();
	await expect(redirect).toHaveValue('');
	await page.getByRole('button', { name: 'Remove https://app.example.com/callback' }).click();
	await page
		.getByRole('alertdialog', { name: 'Remove https://app.example.com/callback?' })
		.getByRole('button', { name: 'Remove' })
		.click();
	await expect(redirects.getByText('https://app.example.com/callback')).toHaveCount(0);

	// A new secret key for the backend is shown once.
	await page.getByRole('button', { name: 'Rotate' }).click();
	await page
		.getByRole('alertdialog', { name: 'Rotate the secret key of production?' })
		.getByRole('button', { name: 'Rotate' })
		.click();
	const key = page.getByRole('dialog', { name: 'New secret key' });
	await expect(key.getByRole('status', { name: 'New secret key' })).toContainText('oxs_');
	await key.getByRole('button', { name: 'Done' }).click();
	await expect(key).toHaveCount(0);

	expect(problems).toEqual([]);
});

test('auth: the sign-in pages say whether they serve, and why not yet', async ({ page }) => {
	const problems = watch(page);
	await openAuth(page);
	await tabs(page).getByRole('link', { name: 'Sign-in' }).click();

	// Ready: one word, and nothing to open.
	const state = page.getByTestId('sign-in-state');
	await expect(state).toHaveText('Ready');
	await expect(page.getByRole('link', { name: /^Sign-in pages:/ })).toHaveCount(0);

	// No database server has room: still preparing; the reason is beside the page, and its
	// address can be shared.
	await page.evaluate(() =>
		sessionStorage.setItem('oxarium-mock-signin-state', 'preparing:unschedulable')
	);
	await page.reload();
	await expect(state).toHaveText('Preparing');
	await state.click();
	await expect(page).toHaveURL(/[?&]open=sign-in-state/);
	const details = page.getByRole('complementary', { name: 'Details' });
	await expect(details).toContainText('No database server has room for the workspace database.');
	await expect(details.getByRole('link', { name: 'Open the workspace database' })).toBeVisible();
	await page.keyboard.press('Escape');
	await expect(details).toHaveCount(0);

	// Failed, with the reason; the workspace's own page says the same.
	await page.evaluate(() =>
		sessionStorage.setItem('oxarium-mock-signin-state', 'failed:schema_failed')
	);
	await page.goto('/w/acme/sign-in?open=sign-in-state');
	await expect(page.getByTestId('sign-in-state')).toHaveText('Failed');
	await expect(details).toContainText('The sign-in tables could not be added.');

	// The pages are ready, but nobody can sign in: why, and since when.
	await page.evaluate(() => sessionStorage.setItem('oxarium-mock-signin-state', 'away:database'));
	await page.goto('/w/acme/sign-in?open=sign-in-state');
	await expect(page.getByTestId('sign-in-state')).toHaveText('Not working');
	await expect(details).toContainText('The workspace database does not answer.');
	await expect(details).toContainText(/Since.*\d{2}:\d{2}/);

	expect(problems).toEqual([]);
});

test('auth: attributes: define, edit what may change, delete by typing the name', async ({
	page
}) => {
	const problems = watch(page);
	await openAuth(page);
	// The name rule and a taken name are explained on the field.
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
	// What may change later: who writes it, the session, default and limits. Not name or type.
	await created.getByRole('button', { name: 'Edit tier' }).click();
	const edit = page.getByRole('dialog', { name: 'Edit attribute' });
	await expect(edit.getByLabel('Name')).toBeDisabled();
	await expect(edit.getByLabel('Choices')).toHaveValue('bronze, silver, gold');
	await edit.getByLabel('Choices').fill('bronze, silver, gold, platinum');
	await edit.getByRole('button', { name: 'Save' }).click();
	await expect(edit).toHaveCount(0);
	await expect(created).toContainText('bronze, silver, gold, platinum');
	// Deleting takes every user's value with it: the name is typed.
	await created.getByRole('button', { name: 'Delete tier' }).click();
	const remove = page.getByRole('dialog', { name: 'Delete tier?' });
	await expect(remove.getByRole('button', { name: 'Delete' })).toBeDisabled();
	await remove.getByRole('textbox').fill('tier');
	await remove.getByRole('button', { name: 'Delete' }).click();
	await expect(created).toHaveCount(0);

	expect(problems).toEqual([]);
});

test('auth: attributes: a shared one names the projects that write it', async ({ page }) => {
	const problems = watch(page);
	await openAuth(page);
	await tabs(page).getByRole('link', { name: 'Attributes' }).click();
	// One column says who changes it: `plan`'s projects stand where "Your backend" would.
	await expect(page.getByRole('columnheader', { name: 'Written by' })).toHaveCount(0);
	const plan = page.getByRole('row').filter({ hasText: 'plan' });
	await expect(plan.getByTestId('attribute-changed-by')).toHaveText(/^[^,]+, [^,]+ \+\d+$/);
	// `locale` by no project: people in the console change it.
	const locale = page.getByRole('row').filter({ hasText: 'locale' });
	await expect(locale.getByTestId('attribute-changed-by')).toHaveText('People in the console');
	// A project's own attribute: its backend, and the user where users write it.
	const phone = page.getByRole('row').filter({ hasText: 'phone' });
	await expect(phone.getByTestId('attribute-changed-by')).toHaveText('Your backend and the user');

	// A new one for all projects: none chosen, then one.
	await page.getByRole('button', { name: 'Add attribute' }).click();
	const dialog = page.getByRole('dialog', { name: 'Add attribute' });
	await expect(dialog.getByRole('combobox', { name: 'Projects that may write it' })).toHaveCount(0);
	await dialog.getByLabel('Name').fill('region');
	await dialog.getByRole('combobox', { name: 'Readable by' }).click();
	await page.getByRole('option', { name: 'All projects' }).click();
	const writers = dialog.getByRole('combobox', { name: 'Projects that may write it' });
	await expect(writers).toHaveText('No project');
	await expect(
		dialog.getByText('With none chosen, only people in the console write it.')
	).toBeVisible();
	await writers.click();
	await page.getByRole('option', { name: 'Checkout' }).click();
	await page.keyboard.press('Escape');
	await expect(writers).toHaveText('Checkout');
	await dialog.getByRole('button', { name: 'Add attribute' }).click();
	await expect(dialog).toHaveCount(0);
	const region = page.getByRole('row').filter({ hasText: 'region' });
	await expect(region.getByTestId('attribute-changed-by')).toHaveText('Checkout');

	// Changing the list replaces it: Checkout out, no project left.
	await region.getByRole('button', { name: 'Edit region' }).click();
	const edit = page.getByRole('dialog', { name: 'Edit attribute' });
	const list = edit.getByRole('combobox', { name: 'Projects that may write it' });
	await expect(list).toHaveText('Checkout');
	await list.click();
	await page.getByRole('option', { name: 'Checkout' }).click();
	await page.keyboard.press('Escape');
	await edit.getByRole('button', { name: 'Save' }).click();
	await expect(edit).toHaveCount(0);
	await expect(region.getByTestId('attribute-changed-by')).toHaveText('People in the console');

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

	// Open the first of them: the page says who they are and how they sign in.
	const link = rows.first().getByRole('link');
	const name = (await link.textContent())?.trim() ?? '';
	await link.click();
	// Client-side navigation: the address changes once the user's page is loaded.
	await page.waitForURL(/\/auth\/users\/[^/]+$/);
	await expect(page.getByRole('heading', { name, level: 1 })).toBeVisible();
	const attributes = page.getByRole('region', { name: 'Attributes' });
	await expect(attributes.getByRole('combobox', { name: 'plan' })).toHaveText('team');
	await expect(page.getByTestId('account-state')).toBeVisible();
	await expect(page.getByRole('region', { name: 'Ways in' }).locator('tbody tr')).not.toHaveCount(
		0
	);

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

test('auth: the workspace turns sign-in on, chooses the ways in and the sender', async ({
	page
}) => {
	const problems = watch(page);
	await page.goto('/?mock=demo');
	await expect(page).toHaveURL(/\/w\/acme$/);
	await page
		.getByRole('navigation', { name: 'Workspace navigation' })
		.getByRole('link', { name: 'Sign-in' })
		.click();
	await expect(page.getByRole('heading', { name: 'Sign-in', level: 1 })).toBeVisible();
	await expect(page.getByText('https://acme.auth.example.com').first()).toBeVisible();

	// Every way in is a row with its state in a word.
	const method = (name: string) => page.getByRole('switch', { name, exact: true });
	const ways = page.getByRole('region', { name: 'Ways to sign in' });
	await expect(page.getByTestId('way-github')).toContainText('Off');
	await expect(page.getByTestId('way-apple')).toContainText('Not set up');
	await expect(page.getByTestId('way-google')).toContainText('On');
	// A way turned on here appears in every project.
	const dialog = page.getByRole('dialog');
	await ways.getByRole('button', { name: 'Set up Password' }).click();
	await dialog.getByRole('switch', { name: 'On' }).click();
	await dialog.getByRole('button', { name: 'Save' }).click();
	await expect(dialog).toHaveCount(0);
	await expect(page.getByTestId('way-password')).toContainText('On');
	// The whole document went back: the other ways are as they were.
	await expect(page.getByTestId('way-google')).toContainText('On');
	await expect(page.getByTestId('way-github')).toContainText('Off');

	// Apple needs its team and key before it can be on.
	await ways.getByRole('button', { name: 'Set up Apple' }).click();
	await dialog.getByRole('switch', { name: 'On' }).click();
	await dialog.getByRole('button', { name: 'Save' }).click();
	await expect(dialog.getByText('Required').first()).toBeVisible();
	await dialog.getByRole('button', { name: 'Cancel' }).click();
	await page.getByRole('combobox', { name: 'Who may sign up' }).click();
	await page.getByRole('option', { name: 'Invited people only' }).click();
	await expect(page.getByRole('combobox', { name: 'Who may sign up' })).toHaveText(
		'Invited people only'
	);

	// The Google secret is never shown again; an own sender needs its address and host.
	await ways.getByRole('button', { name: 'Set up Google' }).click();
	await expect(dialog.getByLabel('Client secret')).toHaveValue('');
	await expect(dialog.getByLabel('Client secret')).toHaveAttribute(
		'placeholder',
		'Saved. Type to replace.'
	);
	await dialog.getByRole('button', { name: 'Cancel' }).click();
	const sender = page.getByRole('region', { name: 'Email sender' });
	await sender.getByText('Your SMTP server').click();
	await sender.getByRole('button', { name: 'Save' }).click();
	await expect(sender.getByText('Required')).toBeVisible();
	await sender.getByLabel('From').fill('Acme <login@acme.example.com>');
	await sender.getByLabel('SMTP host').fill('smtp.acme.example.com');
	await sender.getByLabel('Password').fill('not-a-real-password');
	await sender.getByRole('button', { name: 'Save' }).click();
	await expect(page.getByText('Saved', { exact: true })).toBeVisible();
	await expect(sender.getByLabel('Password')).toHaveValue('');

	// People have signed up, so the address stays where it is.
	await expect(
		page.getByText('The address cannot change once people have signed up.')
	).toBeVisible();
	await expect(page.getByLabel('Your own domain')).toHaveCount(0);

	// The project now offers the password too.
	await projectAuth(page);
	await tabs(page).getByRole('link', { name: 'Sign-up' }).click();
	await expect(method('Password')).toBeChecked();

	// Turning sign-in off names the workspace; the project then says where to turn it on.
	await page.goto('/w/acme/sign-in');
	await page.getByRole('button', { name: 'Turn off' }).click();
	await page
		.getByRole('alertdialog', { name: 'Turn off sign-in: Acme' })
		.getByRole('button', { name: 'Turn off' })
		.click();
	await expect(page.getByRole('heading', { name: 'Sign-in is off' })).toBeVisible();
	await projectAuth(page);
	await expect(page.getByText('Sign-in is off for this workspace')).toBeVisible();
	await page.getByRole('link', { name: 'Set up sign-in' }).click();
	await page.getByRole('button', { name: 'Turn on sign-in' }).click();
	await expect(page.getByTestId('way-google')).toContainText('On');

	expect(problems).toEqual([]);
});

test('auth: webhook endpoints, a test event, the delivery log and the signing key', async ({
	page
}) => {
	const problems = watch(page);
	await openAuth(page);
	// Webhooks live in the project's settings now; the old address leads there.
	await page.goto(page.url().replace(/\/auth.*$/, '/auth/webhooks'));
	await page.waitForURL(/\/env\/production\/webhooks$/);
	await expect(
		page.getByRole('navigation', { name: 'Settings' }).getByRole('link', { name: 'Webhooks' })
	).toBeVisible();
	const endpoints = page.getByRole('list', { name: 'Endpoints' });
	await expect(endpoints.getByRole('listitem')).toHaveCount(2);
	await expect(endpoints).toContainText('Turned off after 3 days of failures');

	// The log is one endpoint's; a filter narrows it and a failed event can be sent again.
	const rows = page.locator('tbody tr');
	await expect(rows).toHaveCount(25);
	// The pager's Next fetches the server's next page and steps onto it.
	await page.getByRole('button', { name: 'Next page' }).click();
	await expect(rows).toHaveCount(42);
	await expect(page.getByTestId('table-pager')).toContainText('Showing 26–42 of 42');
	await page.getByRole('combobox', { name: 'Status' }).click();
	await page.getByRole('option', { name: 'Failed' }).click();
	await expect(rows).toHaveCount(1);
	await rows.getByRole('button', { name: /^Send user\.\w+ again$/ }).click();
	await expect(page.getByText(/queued again$/)).toBeVisible();
	await expect(page.getByText('No deliveries match')).toBeVisible();

	// A new endpoint: https only, a private address is refused by the platform.
	await page.getByRole('button', { name: 'Add endpoint' }).click();
	const dialog = page.getByRole('dialog', { name: 'Add endpoint' });
	const add = dialog.getByRole('button', { name: 'Add endpoint' });
	await dialog.getByLabel('URL').fill('http://api.example.com/hook');
	await add.click();
	await expect(dialog.getByText('Enter an https:// URL.')).toBeVisible();
	await dialog.getByLabel('URL').fill('https://10.0.0.8/hook');
	await add.click();
	await expect(dialog.getByText('This address is private.')).toBeVisible();
	await dialog.getByLabel('URL').fill('https://api.example.com/hooks/oxarium');
	await dialog.getByRole('switch', { name: 'All events' }).click();
	await add.click();
	await expect(dialog.getByText('Choose at least one event.')).toBeVisible();
	await dialog.getByRole('checkbox', { name: 'user.deleted' }).click();
	await add.click();
	await expect(dialog).toHaveCount(0);
	const created = endpoints.getByRole('listitem').filter({ hasText: 'api.example.com' });
	await expect(created).toContainText('user.deleted');
	await expect(created).toContainText('Nothing sent yet');

	// A test event says how it went, on both a healthy and a failing address.
	await created
		.getByRole('button', { name: 'Send a test event to https://api.example.com/hooks/oxarium' })
		.click();
	await expect(page.getByText('Test delivered: 200')).toBeVisible();
	await expect(created).toContainText('Delivered');
	await page
		.getByRole('button', { name: 'Send a test event to https://hooks.example.net/crm/oxarium' })
		.click();
	await expect(page.getByText('Test failed: the connection was refused')).toBeVisible();

	// Off and on is immediate; removing names the address.
	const toggle = page.getByRole('switch', {
		name: 'Deliver to https://api.example.com/hooks/oxarium'
	});
	await toggle.click();
	await expect(toggle).not.toBeChecked();
	await created
		.getByRole('button', { name: 'Remove https://api.example.com/hooks/oxarium' })
		.click();
	await page
		.getByRole('alertdialog', { name: 'Remove https://api.example.com/hooks/oxarium?' })
		.getByRole('button', { name: 'Remove' })
		.click();
	await expect(endpoints.getByRole('listitem')).toHaveCount(2);

	// A rotated key leaves the previous one listed for a day.
	const key = page.getByRole('region', { name: 'Signing key' });
	await key.getByRole('button', { name: 'Rotate' }).click();
	await page
		.getByRole('alertdialog', { name: 'Rotate the signing key of Storefront?' })
		.getByRole('button', { name: 'Rotate' })
		.click();
	await expect(key.getByText(/^Previous key whk_/)).toBeVisible();

	// A preview's page shows the key all previews share; rotating it leaves production's alone.
	const productionKey = (await key.getByRole('definition').first().textContent())?.trim();
	expect(productionKey).toMatch(/^whk_/);
	const productionUrl = page.url();
	await page.goto(productionUrl.replace(/\/env\/production\/webhooks$/, '/env/preview/webhooks'));
	const previewKey = page.getByRole('region', { name: "Previews' signing key" });
	const previewId = (await previewKey.getByRole('definition').first().textContent())?.trim();
	expect(previewId).toMatch(/^whk_/);
	expect(previewId).not.toBe(productionKey);
	await previewKey.getByRole('button', { name: 'Rotate' }).click();
	await page
		.getByRole('alertdialog', { name: "Rotate the previews' signing key of Storefront?" })
		.getByRole('button', { name: 'Rotate' })
		.click();
	await expect(previewKey.getByText(`Previous key ${previewId},`, { exact: false })).toBeVisible();
	await page.goto(productionUrl);
	await expect(
		page.getByRole('region', { name: 'Signing key' }).getByRole('definition').first()
	).toHaveText(productionKey ?? '');

	expect(problems).toEqual([]);
});

test('auth: add a user by invitation or at once, and an address the project has', async ({
	page
}) => {
	const problems = watch(page);
	await openAuth(page);
	const users = page.locator('main');

	// An invitation, the default: the new account's page says what happened and until when.
	await page.getByRole('button', { name: 'Add user' }).first().click();
	const dialog = page.getByRole('dialog');
	await expect(dialog.getByRole('radio', { name: /Send an invitation/ })).toBeChecked();
	await dialog.getByRole('textbox', { name: 'Email' }).fill('new.person@example.com');
	await dialog.getByRole('button', { name: 'Send invitation' }).click();
	await page.waitForURL(/\/auth\/users\/[^/?]+$/);
	await expect(
		page.getByText('Invitation sent to new.person@example.com. The link is good for 7 days.')
	).toBeVisible();
	await expect(page.getByTestId('account-state')).toHaveText('Invited, not accepted yet');
	await expect(page.getByText(/^Link good until /)).toBeVisible();
	await page.getByRole('button', { name: 'Send again' }).click();
	await expect(page.getByText('Invitation sent again to new.person@example.com')).toBeVisible();

	// The list says the same.
	await projectAuth(page);
	await expect(
		users
			.getByRole('row')
			.filter({ hasText: 'new.person@example.com' })
			.getByTestId('account-state')
	).toHaveText('Invited, not accepted yet');

	// At once, with a generated password: there is no mail, the address counts as confirmed.
	await page.getByRole('button', { name: 'Add user' }).first().click();
	await dialog.getByRole('textbox', { name: 'Email' }).fill('at.once@example.com');
	await dialog.getByText('Add without a mail').click();
	await dialog.getByRole('button', { name: 'Generate' }).click();
	await expect(dialog.getByLabel('Password (optional)')).toHaveValue(/^[A-Za-z0-9]{20}$/);
	await dialog.getByRole('button', { name: 'Add user' }).click();
	await page.waitForURL(/\/auth\/users\/[^/?]+$/);
	await expect(page.getByText('at.once@example.com was added and can sign in now.')).toBeVisible();

	// An address this project has: said beside the field, with the way to that user.
	await projectAuth(page);
	await page.getByRole('button', { name: 'Add user' }).first().click();
	await dialog.getByRole('textbox', { name: 'Email' }).fill('AT.once@example.com');
	await dialog.getByRole('button', { name: 'Send invitation' }).click();
	await expect(dialog.getByText('This project already has a user with this address')).toBeVisible();
	await dialog.getByTestId('add-user-taken').click();
	await page.waitForURL(/\/auth\/users\/[^/?]+$/);
	await expect(page.getByRole('heading', { name: 'at.once@example.com', level: 1 })).toBeVisible();

	expect(problems).toEqual([]);
});
