import { expect, test, type Page } from '@playwright/test';
import { open } from './screens';

// A server installed with only Enter keeps its backups itself: nothing asks about the recovery
// key, which lies beside them. Nor does one without any storage, whose key opens nothing yet. Once
// an operator sets a bucket, the console asks where an operator looks without searching for it:
// Today's "Needs you" and the installation page. The databases begin their backups in the bucket.

const settle = async (page: Page, path: string) => {
	await page.goto(path);
	await expect(page.locator('main h1').first()).toBeVisible();
	await page.waitForLoadState('networkidle');
};

test('a self-hosted operator reaches the server from the account menu', async ({ page }) => {
	await open(page, 'light', 'en', 'installed');
	await page.getByRole('button', { name: /^Account menu/ }).click();
	await page.getByRole('menuitem', { name: 'Server', exact: true }).click();
	await expect(page).toHaveURL(/\/servers$/);
	await expect(page.locator('main h1').first()).toBeVisible();
});

test('backups on the server itself: for how long, and a bucket in their place', async ({
	page
}) => {
	await page.addInitScript(() => {
		localStorage.setItem('locale', 'en');
		sessionStorage.setItem('oxarium-mock-latency', '0');
	});
	await page.goto('/?mock=demo');
	await expect(page).toHaveURL(/\/w\/acme$/);
	await page.evaluate(() => sessionStorage.setItem('oxarium-mock-backup', 'server'));
	await settle(page, '/w/acme/projects');
	await page.getByRole('link', { name: 'Storefront', exact: true }).first().click();
	await expect(page).toHaveURL(/\/p\/[^/]+$/);
	const project = new URL(page.url()).pathname;
	await settle(page, project);
	await expect(page.getByTestId('today-backup')).toHaveCount(0);
	await settle(page, '/servers/installation');
	await expect(page.getByTestId('storage-on-server')).toHaveText(
		'Backups stay on this server for 3 days and are lost together with it.'
	);
	await expect(page.getByTestId('storage')).toHaveCount(0);
	await expect(page.getByTestId('recovery-key')).toHaveCount(0);

	// The form is empty: the server's own storage is no bucket to change.
	await page.getByRole('button', { name: 'Set a bucket' }).click();
	const form = page.getByRole('dialog');
	await expect(form.getByLabel('Endpoint')).toHaveValue('');
	await expect(form.getByLabel('Bucket')).toHaveValue('');
	await form.getByLabel('Endpoint').fill('https://s3.example.com');
	await form.getByLabel('Region').fill('auto');
	await form.getByLabel('Bucket').fill('oxarium-elsewhere');
	await form.getByLabel('Access key ID').fill('key-id');
	await form.getByRole('button', { name: 'Save' }).click();
	await expect(form.getByLabel('Secret access key')).toBeFocused();
	await form.getByLabel('Secret access key').fill('secret');
	await form.getByRole('button', { name: 'Save' }).click();
	await expect(form).toHaveCount(0);
	await expect(page.getByTestId('storage')).toContainText('oxarium-elsewhere');
	await expect(page.getByTestId('storage-on-server')).toHaveCount(0);
	await expect(page.getByRole('button', { name: 'Change' })).toBeVisible();

	// From now on the bucket and the key bring the server back: the question comes with the bucket.
	await expect(page.getByTestId('recovery-key-question')).toBeVisible();
	await settle(page, project);
	await expect(page.getByTestId('today-backup')).toContainText('Confirm the recovery key');
});

test('a bucket set later: backups start, and the recovery key is asked about', async ({ page }) => {
	test.setTimeout(120_000);
	await page.addInitScript(() => {
		localStorage.setItem('locale', 'en');
		sessionStorage.setItem('oxarium-mock-latency', '0');
	});
	// The self-hosted demo on a server without storage (as the released server answers from 0.1.0-rc.3).
	await page.goto('/?mock=demo');
	await expect(page).toHaveURL(/\/w\/acme$/);
	await page.evaluate(() => sessionStorage.setItem('oxarium-mock-backup', 'off'));
	await settle(page, '/w/acme/projects');
	await page.getByRole('link', { name: 'Storefront', exact: true }).first().click();
	await expect(page).toHaveURL(/\/p\/[^/]+$/);
	const project = new URL(page.url()).pathname;

	// Without a bucket: no question and no line on Today; the database's backups are off.
	await settle(page, project);
	await expect(page.getByTestId('today-backup')).toHaveCount(0);
	await settle(page, `${project}/env/production/database/backups`);
	await expect(
		page.getByText('Backups are off. This server has no storage for them yet.')
	).toBeVisible();
	await expect(page.getByRole('button', { name: 'Back up now' })).toHaveCount(0);
	await settle(page, '/servers/installation');
	await expect(page.getByTestId('recovery-key-question')).toHaveCount(0);
	await expect(page.getByTestId('recovery-key-command')).toBeVisible();

	// The bucket, from the installation page.
	await page.getByRole('button', { name: 'Set up storage' }).first().click();
	const form = page.getByRole('dialog');
	// A plain http:// bucket on the internet is refused, and the form says why at the endpoint.
	await form.getByLabel('Endpoint').fill('http://s3.example.com');
	await form.getByLabel('Region').fill('auto');
	await form.getByLabel('Bucket').fill('oxarium-backups');
	await form.getByLabel('Access key ID').fill('key-id');
	await form.getByLabel('Secret access key').fill('secret');
	await form.getByRole('button', { name: 'Save' }).click();
	await expect(form.getByText('A bucket on the internet needs an https:// endpoint')).toBeVisible();
	await expect(form.getByLabel('Endpoint')).toBeFocused();
	// http:// in the server's own network is fine; a bucket that cannot be written to is said so.
	await form.getByLabel('Endpoint').fill('http://10.0.0.5:9000');
	await form.getByLabel('Bucket').fill('missing');
	await form.getByRole('button', { name: 'Save' }).click();
	await expect(
		form.getByText(
			'The bucket could not be written to. Check the endpoint, the bucket and the keys.'
		)
	).toBeVisible();
	await expect(form.getByText('A bucket on the internet needs an https:// endpoint')).toHaveCount(
		0
	);
	await form.getByLabel('Endpoint').fill('https://s3.example.com');
	await form.getByLabel('Bucket').fill('oxarium-backups');
	await form.getByRole('button', { name: 'Save' }).click();
	await expect(form).toHaveCount(0);

	// As on a real server, nothing to confirm until the first platform backup (there within ten
	// minutes) has named the key; then it is asked on the installation page and on Today.
	await settle(page, '/servers/installation');
	await expect(page.getByTestId('recovery-key-question')).toHaveCount(0);
	await expect(async () => {
		await settle(page, '/servers/installation');
		await expect(page.getByTestId('recovery-key-question')).toBeVisible({ timeout: 2_000 });
	}).toPass({ timeout: 45_000 });
	await settle(page, project);
	await expect(page.getByTestId('today-backup')).toContainText('Confirm the recovery key');

	// The database's backups are on: no "off", and a backup can be taken.
	await settle(page, `${project}/env/production/database/backups`);
	await expect(
		page.getByText('Backups are off. This server has no storage for them yet.')
	).toHaveCount(0);
	await expect(page.getByRole('button', { name: 'Back up now' })).toBeVisible();
});

test('the installation page says whose end users cannot sign in, and what to do', async ({
	page
}) => {
	await page.addInitScript(() => {
		localStorage.setItem('locale', 'en');
		sessionStorage.setItem('oxarium-mock-latency', '0');
	});
	await page.goto('/?mock=demo');
	await expect(page).toHaveURL(/\/w\/acme$/);
	const notice = page.getByTestId('sign-in-unavailable');
	await settle(page, '/servers/installation');
	await expect(page.getByTestId('backup-state')).toBeVisible();
	await expect(notice).toHaveCount(0);

	const says = async (reason: string) => {
		await page.evaluate(
			(state) => sessionStorage.setItem('oxarium-mock-signin-state', state),
			`away:${reason}`
		);
		await settle(page, '/servers/installation');
		await expect(notice.getByRole('listitem').first()).toBeVisible();
	};
	await says('database');
	await expect(notice.getByRole('listitem').first()).toHaveText(
		/^\s*End users of .+ cannot sign in since .*\d{2}:\d{2}: its database does not answer\.$/
	);
	await expect(notice).toContainText('sudo journalctl -u oxarium-node');
	await says('router');
	await expect(notice).toContainText(
		'the part of Oxarium that leads to the databases is not running'
	);
	await expect(notice).toContainText('sudo systemctl restart oxarium-node');

	// The parts of the server say it too, and since when.
	await settle(page, '/servers/status');
	const signIn = page.getByTestId('status-components').getByRole('listitem').filter({
		hasText: 'Sign-in'
	});
	await expect(signIn).toContainText('18 min');
	// What it says takes no room from its days alone: those of every part stand under each other.
	const days = await page
		.getByTestId('status-components')
		.getByRole('img')
		.evaluateAll((all) => all.map((el) => Math.round(el.getBoundingClientRect().width)));
	expect(new Set(days).size).toBe(1);

	// A server from before this has no such answer: its page stands as it did.
	await open(page, 'light', 'en', 'installed');
	await settle(page, '/servers/installation');
	await expect(page.getByTestId('backup-state')).toBeVisible();
	await expect(notice).toHaveCount(0);
});

test('the installation page stays where it is while something is asked again', async ({ page }) => {
	// The question about sign-in has no answer here, so it is asked each time the window comes back:
	// what somebody is typing stays.
	await page.addInitScript(() => sessionStorage.setItem('oxarium-mock-backup', 'off'));
	await open(page, 'light', 'en', 'installed');
	await settle(page, '/servers/installation');
	await page.getByRole('button', { name: 'Set up storage' }).first().click();
	const endpoint = page.getByRole('dialog').getByLabel('Endpoint');
	await endpoint.fill('https://s3.example.com');
	await page.evaluate(() => window.dispatchEvent(new Event('visibilitychange')));
	await page.waitForTimeout(500);
	await expect(endpoint).toHaveValue('https://s3.example.com');

	// One that failed is asked again in its own place.
	await page.evaluate(() => sessionStorage.setItem('oxarium-mock-fail', '500'));
	await settle(page, '/servers/installation');
	const again = page.getByRole('main').getByRole('button', { name: 'Try again' }).first();
	await expect(again).toBeVisible({ timeout: 15_000 });
	await page.evaluate(() => sessionStorage.removeItem('oxarium-mock-fail'));
	await again.click();
	await expect(page.getByTestId('backup-state')).toBeVisible();
});
