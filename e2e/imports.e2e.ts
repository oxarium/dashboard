import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { spilled } from './screens';

/** WCAG 2.2 AA violations of what is on screen now, one line per element. */
async function axe(page: Page): Promise<string[]> {
	const result = await new AxeBuilder({ page })
		.withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
		.analyze();
	return result.violations.flatMap((violation) =>
		violation.nodes.map(
			(node) => `${violation.id}: ${node.target.join(' ')} ${node.failureSummary?.slice(0, 260)}`
		)
	);
}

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

const PASSWORD = 'pw-Q7x9-never-shown';
const TOKEN = 'vercel_tok_Z8m2k4';
const databaseUrl = (db = 'postgres', host = 'db.abcd.supabase.co') =>
	`postgresql://postgres:${PASSWORD}@${host}:5432/${db}?sslmode=require`;

/** Signs in to the demo (Rani: owner) and opens the Imports page of Billing API. */
async function openImports(page: Page): Promise<void> {
	await page.goto('/?mock=demo');
	await expect(page).toHaveURL(/\/w\/acme$/);
	await page.goto('/w/acme/projects');
	await page.getByRole('link', { name: 'Billing API', exact: true }).first().click();
	await expect(page).toHaveURL(/\/p\/[^/]+$/);
	// Imports is a section of the project's settings.
	await page
		.getByRole('navigation', { name: 'Project navigation' })
		.getByRole('link', { name: 'Settings' })
		.click();
	const imports = page
		.getByRole('navigation', { name: 'Settings' })
		.getByRole('link', { name: 'Imports' });
	await imports.click();
	await expect(imports).toHaveAttribute('aria-current', 'page');
}

/** Neither the page nor any field holds a secret once the import was started. */
async function expectNoSecret(page: Page): Promise<void> {
	const html = await page.content();
	expect(html).not.toContain(PASSWORD);
	expect(html).not.toContain(TOKEN);
	const values = await page
		.locator('input, textarea')
		.evaluateAll((els) => els.map((el) => (el as HTMLInputElement).value));
	expect(values.join('\n')).not.toContain(PASSWORD);
	expect(page.url()).not.toContain(PASSWORD);
}

async function startSupabase(page: Page, url: string): Promise<void> {
	await page.getByLabel('Connection string').fill(url);
	await page.getByRole('button', { name: 'Start import' }).click();
	await expect(page).toHaveURL(/\/imports\/[0-9a-f-]+$/);
}

const ready = (page: Page) =>
	expect(page.getByRole('heading', { name: 'Cutover to production' })).toBeVisible({
		timeout: 15_000
	});

test('imports: start, progress, report, cutover held for approval, approved, done', async ({
	page
}) => {
	test.setTimeout(90_000);
	const problems = watch(page);
	await openImports(page);

	// Nothing is sent before the form makes sense, and a message never repeats the secret.
	await page.getByRole('button', { name: 'Start import' }).click();
	await expect(page.getByText('Required.')).toBeVisible();
	await page.getByLabel('Connection string').fill(`mysql://root:${PASSWORD}@db.example.com/app`);
	await page.getByRole('button', { name: 'Start import' }).click();
	await expect(page.getByText('It starts with postgresql:// or postgres://.')).toBeVisible();
	await expect(page.getByLabel('Connection string')).toHaveAttribute('type', 'password');

	await page.getByRole('checkbox', { name: /^Vercel/ }).click();
	await page.getByLabel('Connection string').fill(databaseUrl());
	await page.getByLabel('Vercel token').fill(TOKEN);
	await page.getByRole('textbox', { name: 'Project', exact: true }).fill('storefront');
	expect(await axe(page)).toEqual([]);
	await page.getByRole('button', { name: 'Start import' }).click();
	await expect(page).toHaveURL(/\/imports\/[0-9a-f-]+$/);
	await expect(
		page.getByRole('heading', { name: 'Import from Supabase and Vercel' })
	).toBeVisible();
	await expectNoSecret(page);

	// Progress: it runs in a preview, then waits for a person.
	await expect(
		page.getByRole('status').filter({ hasText: 'Production is not touched' })
	).toBeVisible();
	await expect(page.getByRole('list', { name: 'Progress' })).toBeVisible();
	await ready(page);
	await expect(page.getByText('Ready to check').first()).toBeVisible();

	// The report: what visitors lose first, then rows, extensions, RLS, users, variables, domains.
	const verification = page.getByRole('region', { name: 'Verification' });
	await expect(verification).toContainText('Passed');
	await expect(verification.getByRole('listitem').first()).toContainText(
		'3 tables and 2 functions that visitors reached at the source are closed here'
	);
	await expect(verification.getByRole('listitem').nth(1)).toContainText(
		'anon 15 s (here 3 s), public.sales_report() 120 s (here 60 s)'
	);
	const closed = page.getByRole('region', { name: 'Closed to visitors' });
	await expect(closed.getByRole('row', { name: /public\.products/ })).toContainText('RLS off');
	await expect(
		closed.getByRole('button', { name: 'Copy SQL that opens public.products' })
	).toBeVisible();
	await expect(closed.getByRole('row', { name: /public\.orders/ })).toContainText(
		'Needs public.is_staff(uuid)'
	);
	await expect(page.getByRole('region', { name: "Closed to your app's server" })).toContainText(
		'public.sales_by_month'
	);
	await expect(page.getByRole('region', { name: 'Needs a change' })).toContainText(
		'Use the webhook user.created.'
	);
	await expect(
		page.getByRole('region', { name: 'Tables' }).getByRole('row', { name: /public\.orders/ })
	).toContainText('Counts match');
	await expect(page.getByRole('list', { name: 'Not available here' })).toContainText(
		'use gen_random_uuid() instead'
	);
	await expect(page.getByText('3 of 4 policies came along.')).toBeVisible();
	await expect(page.getByText('schema "storage" does not exist')).toBeVisible();
	// The users: who comes and with what, who does not, and what has to be ready for them.
	const providers = page.getByRole('region', { name: 'Sign-in providers to switch on' });
	await expect(providers).toContainText('GitHub');
	await expect(
		providers.getByRole('button', { name: 'Copy callback URL for GitHub' })
	).toBeVisible();
	const users = page.getByRole('region', { name: /^Users/ });
	await expect(users.getByRole('list', { name: 'Come along' })).toContainText(/140\s*sessions/);
	await expect(users.getByRole('list', { name: 'Come with less' })).toContainText(
		'their second step cannot come'
	);
	await expect(users.getByRole('list', { name: 'Do not come' })).toContainText(
		'same email as another user'
	);
	await expect(users).toContainText('rani@example.com');
	// The project answers at the source's name, so the app needs no storage key.
	const app = page.getByRole('region', { name: 'In your app' });
	await expect(app).toContainText('supabase.auth.refreshSession()');
	await expect(app).not.toContainText('storageKey');
	await expect(page.getByRole('list', { name: 'Set these by hand' })).toContainText(
		'SENTRY_AUTH_TOKEN'
	);
	await expect(page.getByRole('list', { name: 'Domains' })).toContainText('shop.example.com');
	expect(await axe(page)).toEqual([]);

	// On a phone too, why something is closed stands beside its name.
	const desktop = page.viewportSize()!;
	await page.setViewportSize({ width: 320, height: 640 });
	const beyond = await closed.getByRole('table').evaluate((table) => {
		const list = table.closest('.overflow-x-auto')!;
		const main = document.querySelector('main')!;
		return [list.scrollWidth - list.clientWidth, main.scrollWidth - main.clientWidth];
	});
	expect(beyond).toEqual([0, 0]);
	expect(await spilled(page)).toEqual([]);
	await page.setViewportSize(desktop);

	// The cutover is held for approval: nothing reaches production yet.
	await expect(page.getByRole('checkbox', { name: 'Users stay signed in' })).toBeChecked();
	await page.getByRole('button', { name: 'Ask for cutover' }).click();
	await expect(
		page.getByText('Held for approval. Nothing has been written to production.')
	).toBeVisible();
	await expect(page.getByText('Import cutover: restore 5 tables')).toBeVisible();
	await expect(page.getByText('Waiting for approval').first()).toBeVisible();
	expect(await axe(page)).toEqual([]);

	// Approved where every approval is decided.
	const importUrl = page.url();
	await page.getByRole('link', { name: 'All approvals' }).click();
	await expect(page.getByRole('heading', { name: 'Approvals', level: 1 })).toBeVisible();
	const row = page.getByRole('listitem').filter({ hasText: 'Import cutover' });
	await expect(row).toContainText('restore 5 tables');
	await row.getByRole('button', { name: 'Approve' }).click();
	await expect(page.getByText('Approved and applied.')).toBeVisible();

	await page.goto(importUrl);
	await expect(
		page.getByText('The cutover is done. Production has the imported data.')
	).toBeVisible({
		timeout: 15_000
	});
	const wrote = page.getByRole('list', { name: 'What the cutover wrote' });
	await expect(wrote).toContainText('5 tables and 30,719 rows restored into production');
	await expect(wrote).toContainText('RESEND_API_KEY');
	await expect(wrote).toContainText('Sessions that came along: 140.');
	await expect(page.getByText('Completed').first()).toBeVisible();

	// The connection to the source is kept for the sessions, and ends here when somebody says so.
	const source = page.getByRole('region', { name: 'Connection to Supabase' });
	await expect(source).toContainText('Kept until');
	expect(await axe(page)).toEqual([]);
	await source.getByRole('button', { name: 'Erase connection' }).click();
	const confirm = page.getByRole('alertdialog');
	await expect(confirm).toContainText('may have to sign in again');
	await confirm.getByRole('button', { name: 'Erase connection' }).click();
	await expect(source).toContainText('by hand');
	await expect(source).not.toContainText('Kept until');
	await expect(source.getByRole('button', { name: 'Erase connection' })).toHaveCount(0);
	await expectNoSecret(page);
	expect(problems).toEqual([]);
});

test('imports: a project that cannot answer at the old name, and a cutover without the sessions', async ({
	page
}) => {
	test.setTimeout(60_000);
	const problems = watch(page);
	await openImports(page);
	await startSupabase(page, databaseUrl('host_taken'));
	await ready(page);
	await expect(page.getByRole('region', { name: 'In your app' })).toContainText(
		"auth: { storageKey: 'sb-abcdefghijklmnopqrst-auth-token' }"
	);
	await page.getByRole('checkbox', { name: 'Users stay signed in' }).click();
	await page.getByRole('button', { name: 'Ask for cutover' }).click();
	await expect(page.getByText(/without their sessions/)).toBeVisible();
	await page.getByRole('button', { name: 'Approve cutover' }).click();
	await expect(page.getByRole('list', { name: 'What the cutover wrote' })).toContainText(
		'everybody signs in again',
		{ timeout: 15_000 }
	);
	await expect(page.getByRole('region', { name: 'Connection to Supabase' })).toHaveCount(0);
	expect(problems).toEqual([]);
});

test('imports: a failed import, a cutover that stops, and an import that expires', async ({
	page
}) => {
	test.setTimeout(90_000);
	const problems = watch(page);
	await page.addInitScript(() => sessionStorage.setItem('oxarium-mock-import-expiry-s', '12'));
	await openImports(page);

	// The source cannot be reached: said plainly, with the way forward.
	await startSupabase(page, databaseUrl('postgres', 'unreachable.example.com'));
	const failure = page.getByRole('alert').filter({ hasText: 'The import failed.' });
	await expect(failure).toBeVisible({ timeout: 10_000 });
	await expect(failure).toContainText('could not be reached');
	await expect(failure).toContainText('Production was not changed');
	expect(await axe(page)).toEqual([]);
	await failure.getByRole('link', { name: 'Start a new import' }).click();
	await expect(page.getByRole('list', { name: 'Earlier imports' })).toContainText('Failed');

	// A cutover the servers kept interrupting comes back ready, and can be asked again. Approved
	// right here, by the owner.
	await startSupabase(page, databaseUrl('interrupted'));
	await expectNoSecret(page);
	await ready(page);
	await page.getByRole('button', { name: 'Ask for cutover' }).click();
	await page.getByRole('button', { name: 'Approve cutover' }).click();
	await expect(page.getByText('Cutover approved. It is writing production now.')).toBeVisible();
	const stopped = page.getByRole('alert').filter({ hasText: 'The last cutover attempt stopped' });
	await expect(stopped).toBeVisible({ timeout: 15_000 });
	await expect(stopped).toContainText('does what is still missing');
	await expect(page.getByRole('button', { name: 'Ask for cutover again' })).toBeVisible();

	// Canceled, then a fresh one that nobody cuts over expires.
	await page.getByRole('button', { name: 'Cancel import' }).click();
	await page.getByRole('alertdialog').getByRole('button', { name: 'Cancel import' }).click();
	await expect(page.getByText('This import was canceled.')).toBeVisible();
	await page.getByRole('link', { name: 'Imports', exact: true }).first().click();
	await startSupabase(page, databaseUrl());
	await ready(page);
	await expect(page.getByText('Ask for the cutover before')).toBeVisible();
	// Nobody reloads: the page looks again when the import is due to expire.
	await expect(page.getByText('This import expired.')).toBeVisible({ timeout: 20_000 });
	await expect(page.getByRole('button', { name: 'Ask for cutover' })).toHaveCount(0);
	expect(await axe(page)).toEqual([]);
	expect(problems).toEqual([]);
});

test('imports: with the Data API off no rule comes, and the report says so first', async ({
	page
}) => {
	const problems = watch(page);
	await openImports(page);
	await startSupabase(page, databaseUrl('api_off'));
	await ready(page);
	await expect(
		page.getByRole('region', { name: 'Verification' }).getByRole('listitem').first()
	).toContainText('4 policies and row level security did not come');
	const closed = page.getByRole('region', { name: 'Closed to visitors' });
	await expect(closed.getByRole('row', { name: /profiles/ })).toContainText('Data API off');
	// No statement opens anything while nobody serves it.
	await expect(closed.getByRole('button', { name: /^Copy SQL/ })).toHaveCount(0);
	const rules = page.getByRole('region', { name: 'Row level security' });
	await expect(rules).toContainText("Nothing limits which rows your app's server sees.");
	await expect(rules.getByRole('link', { name: "Open the Data API's settings" })).toHaveAttribute(
		'href',
		/\/database\/settings$/
	);
	expect(await axe(page)).toEqual([]);
	expect(problems).toEqual([]);
});
