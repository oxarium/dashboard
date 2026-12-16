import { expect, test, type Page } from '@playwright/test';
import { DEMO_CLOUD } from './screens';
import { totp } from './totp';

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

async function signInAs(page: Page, email: string) {
	await page.getByRole('button', { name: 'Account menu' }).click();
	await page.getByRole('menuitem', { name: 'Sign out' }).click();
	await expect(page).toHaveURL(/\/login/);
	await page.getByLabel('Email').fill(email);
	await page.getByLabel('Password', { exact: true }).fill('password1234');
	await page.getByRole('button', { name: 'Sign in' }).click();
}

test('two-step verification required: set up in place, typed input survives', async ({ page }) => {
	const problems = watch(page);
	await page.goto('/?mock=demo');
	await expect(page).toHaveURL(/\/w\/acme$/);

	// Dimas is an admin and operator without two-step verification.
	await signInAs(page, 'dimas@example.com');
	// Sent to the setup first (it is already started), with home as the page to go on to.
	await expect(page).toHaveURL(/\/account\/security\?next=%2F$/);
	await expect(page.getByLabel('6-digit code')).toBeVisible();

	// Browsing still works, reloads included; a short notice says what is needed.
	await page.goto('/servers/operators');
	await expect(page).toHaveURL(/\/servers\/operators$/);
	await expect(page.getByText('Turn on two-step verification to make changes.')).toBeVisible();
	const email = page.getByLabel('Email');
	await email.fill('sari@example.com');
	await page.getByRole('button', { name: 'Add operator' }).click();

	// The change is refused; the setup opens on top of the page.
	const dialog = page.getByRole('dialog', { name: 'Two-step verification' });
	await expect(dialog).toBeVisible();
	const secret = (await dialog.locator('code').first().textContent())!.replace(/\s/g, '');
	await dialog.getByLabel('6-digit code').fill(totp(secret).code);
	await dialog.getByRole('button', { name: 'Confirm' }).click();
	await expect(dialog.getByRole('heading', { name: 'Recovery codes' })).toBeVisible();
	await dialog.getByRole('button', { name: 'Done' }).click();
	await expect(dialog).toHaveCount(0);

	// What was typed is still there, the stale error is gone, and the change goes through now.
	await expect(email).toHaveValue('sari@example.com');
	await expect(page.getByText('Turn on two-step verification before making changes.')).toHaveCount(
		0
	);
	await expect(page.getByText('Turn on two-step verification to make changes.')).toHaveCount(0);
	await page.getByRole('button', { name: 'Add operator' }).click();
	await expect(page.getByRole('row', { name: /Sari Lestari/ })).toBeVisible();

	expect(problems).toEqual([]);
});

test('fleet: add server, it joins, run a workload, drain it, remove it', async ({ page }) => {
	test.setTimeout(120_000);
	const problems = watch(page);
	// Adding, draining and removing servers is the hosted cloud's.
	await page.goto(DEMO_CLOUD);
	await expect(page).toHaveURL(/\/w\/acme$/);

	// The servers are the operators' area: not in the workspace's list, reached from the account menu.
	await expect(
		page.getByRole('navigation', { name: 'Workspace navigation' }).getByRole('link', {
			name: 'Servers'
		})
	).toHaveCount(0);
	await page.getByRole('button', { name: /^Account menu/ }).click();
	await page.getByRole('menuitem', { name: 'Admin console' }).click();
	await page
		.getByRole('navigation', { name: 'Admin console navigation' })
		.getByRole('link', { name: 'Capacity' })
		.click();
	await expect(page.getByRole('heading', { name: 'Capacity', level: 1 })).toBeVisible();
	await expect(page.getByText("Workloads that can't be placed: 1")).toBeVisible();
	// The scheduler's reason code, in words, with what to do about it.
	await expect(
		page.getByText('Pool edge has fewer servers than replicas. Add a server or lower the replicas.')
	).toBeVisible();

	// Add a compute server: the join command is shown once, then the page waits for it.
	await page.goto('/servers/add?pool=compute');
	await page.getByRole('button', { name: 'Create join command' }).click();
	const command = page.locator('main pre');
	await expect(command).toContainText('oxarium-node join --server https://');
	await expect(command).toContainText('--token oxj_');
	await expect(page.getByText('Waiting for the server…')).toBeVisible();
	await expect(page).toHaveURL(/\/servers\/nodes\/[^/]+$/, { timeout: 20_000 });
	await expect(page.getByRole('heading', { name: 'compute-4' })).toBeVisible();
	const nodeUrl = new URL(page.url()).pathname;
	await expect(page.getByText('Ready', { exact: true })).toBeVisible({ timeout: 20_000 });

	// A system workload on the compute pool; the new, empty server gets a replica.
	await page.goto('/servers/workloads');
	await page.getByRole('button', { name: 'Create workload' }).first().click();
	const sheet = page.getByRole('dialog');
	await sheet.getByLabel('Name').fill('batch');
	await sheet.getByRole('combobox', { name: 'Pool' }).click();
	await page.getByRole('option', { name: 'compute' }).click();
	await sheet.getByLabel('Image').fill('ghcr.io/example/batch:1.0');
	await sheet.getByLabel('Replicas').fill('2');
	await sheet.getByRole('button', { name: 'Create workload' }).click();
	await expect(sheet).toHaveCount(0);
	await page.getByRole('link', { name: 'batch' }).click();
	await expect(page.getByText('2 of 2 running')).toBeVisible({ timeout: 20_000 });
	await expect(page.getByRole('link', { name: 'compute-4' })).toBeVisible();

	// Drain: the replica starts elsewhere before it stops here.
	await page.goto(nodeUrl);
	await expect(page.getByRole('button', { name: 'Remove server' })).toBeDisabled();
	await page.getByRole('button', { name: 'Drain' }).click();
	await expect(page.getByText('Drained.')).toBeVisible({ timeout: 40_000 });

	// Remove, confirmed by typing the hostname.
	await page.getByRole('button', { name: 'Remove server' }).click();
	const confirm = page.getByRole('dialog');
	await confirm.getByLabel('Type compute-4 to confirm').fill('compute-4');
	await confirm.getByRole('button', { name: 'Remove server' }).click();
	await expect(page).toHaveURL(/\/servers\/nodes$/);
	await expect(page.getByRole('link', { name: 'compute-4' })).toHaveCount(0);

	// The instance audit log has the whole story.
	await page.goto('/servers/audit');
	await expect(page.getByText('Removed server').first()).toBeVisible();
	await expect(page.getByText('Started draining server').first()).toBeVisible();
	await expect(page.getByText('Created workload').first()).toBeVisible();

	expect(problems).toEqual([]);
});

test('operators: grant, and the last operator cannot be revoked', async ({ page }) => {
	const problems = watch(page);
	await page.goto('/?mock=demo');
	await expect(page).toHaveURL(/\/w\/acme$/);
	await page.goto('/servers/operators');
	await expect(page.getByRole('row', { name: /Dimas Pratama/ })).toBeVisible();

	await page.getByLabel('Email').fill('nobody@example.com');
	await page.getByRole('button', { name: 'Add operator' }).click();
	await expect(page.getByText('No account uses this email.')).toBeVisible();
	await expect(page.getByLabel('Email')).toHaveValue('nobody@example.com');

	await page.getByLabel('Email').fill('sari@example.com');
	await page.getByRole('button', { name: 'Add operator' }).click();
	await expect(page.getByRole('row', { name: /Sari Lestari/ })).toBeVisible();

	for (const name of ['Sari Lestari', 'Dimas Pratama']) {
		await page.getByRole('button', { name: `Revoke ${name}` }).click();
		await page.getByRole('alertdialog').getByRole('button', { name: 'Revoke' }).click();
		await expect(page.getByRole('row', { name: new RegExp(name) })).toHaveCount(0);
	}
	await expect(page.getByRole('button', { name: 'Revoke Rani Wijaya' })).toBeDisabled();
	await expect(page.getByText('There must be at least one operator.')).toBeVisible();

	expect(problems).toEqual([]);
});
