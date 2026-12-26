import { expect, test, type Page } from '@playwright/test';

test.beforeEach(async ({ page }) => {
	await page.addInitScript(() => {
		localStorage.setItem('locale', 'en');
		sessionStorage.setItem('oxarium-mock-latency', '0');
	});
});

test('project: deleting it names how many accounts and databases go with it', async ({ page }) => {
	await page.goto('/?mock=demo');
	await expect(page).toHaveURL(/\/w\/acme$/);
	await page.goto('/w/acme/projects');
	await page.getByRole('link', { name: 'Storefront', exact: true }).first().click();
	await expect(page).toHaveURL(/\/p\/[^/]+$/);
	await page.goto(`${new URL(page.url()).pathname}/settings`);
	await page.getByRole('button', { name: 'Delete project' }).click();
	const dialog = page.getByRole('dialog', { name: 'Delete project' });
	// The numbers, never a list; nothing about other projects.
	await expect(dialog).toContainText(/It takes \d+ user accounts? and \d+ databases? with it\./);
	await expect(dialog.getByRole('listitem')).toHaveCount(0);
});

const storefront = async (page: Page) => {
	await page.goto('/?mock=demo');
	await expect(page).toHaveURL(/\/w\/acme$/);
	await page.goto('/w/acme/projects');
	await page.getByRole('link', { name: 'Storefront', exact: true }).first().click();
	await expect(page).toHaveURL(/\/p\/[^/]+$/);
	return new URL(page.url()).pathname;
};

test('project: Today says "approved" only when it is, so the page can be left at once', async ({
	page
}) => {
	const project = await storefront(page);
	const waiting = page.getByTestId('today-needs').getByRole('listitem').filter({
		hasText: 'SENTRY_DSN'
	});
	await waiting.getByRole('button', { name: 'Approve' }).click();
	await expect(page.getByText('Change to SENTRY_DSN approved and applied.')).toBeVisible();
	// A full load: nothing that the page still meant to do is done after it.
	await page.goto(`${project}/env/production/variables`);
	await expect(
		page.getByTestId('variables-list').getByText('SENTRY_DSN', { exact: true })
	).toBeVisible();
	await page.goto(project);
	await expect(page.getByTestId('today-status')).toBeVisible();
	await page.waitForLoadState('networkidle');
	await expect(waiting).toHaveCount(0);
});

test('approvals: each says what will happen, not only for databases', async ({ page }) => {
	await page.goto('/?mock=demo');
	await expect(page).toHaveURL(/\/w\/acme$/);
	await page.goto('/w/acme/approvals');
	const service = page.getByRole('listitem').filter({ hasText: 'Change a service' });
	await expect(service.getByTestId('approval-detail')).toHaveText(
		'web in production: replicas 3, memory 512 MiB'
	);
	await service.getByRole('link', { name: 'production', exact: true }).click();
	await expect(page).toHaveURL(/\/env\/production\/compute$/);
	await page.goBack();
	await service.getByRole('link', { name: 'Checkout', exact: true }).click();
	await expect(
		page.getByTestId('today-needs').getByRole('listitem').filter({ hasText: 'Change a service' })
	).toContainText('web in production: replicas 3');
});

test('approvals: a statement and a command stand there in full before the decision', async ({
	page
}) => {
	await page.goto('/?mock=demo');
	await expect(page).toHaveURL(/\/w\/acme$/);
	await page.goto('/w/acme/approvals');
	const items = page.getByRole('listitem');
	const query = items.filter({ hasText: 'Run SQL' }).getByTestId('approval-detail');
	await expect(query).toContainText(/^UPDATE orders SET .* RETURNING id, customer_id, total;$/);
	const command = items.filter({ hasText: 'Run a command in a container' });
	await expect(command.getByTestId('approval-detail')).toHaveText(
		"sh -c 'node scripts/receipts.js --resend --since 2026-12-24 < /dev/stdin'"
	);
	await expect(command).toContainText('RECEIPT_KEY');
	await expect(command).toContainText('only the requester has seen it');
	await expect(command).toContainText('Runs once, by the requester, within an hour.');

	// On Today there is no way to approve what has not been read: "Review" opens it.
	await command.getByRole('link', { name: 'Checkout', exact: true }).click();
	const need = page
		.getByTestId('today-needs')
		.getByRole('listitem')
		.filter({ hasText: 'Run a command in a container' });
	await expect(need.getByRole('button', { name: 'Approve' })).toHaveCount(0);
	await need.getByText('Review', { exact: true }).click();
	const panel = page.getByRole('complementary').filter({ hasText: 'RECEIPT_KEY' });
	await expect(panel.getByTestId('approval-detail')).toContainText("sh -c 'node scripts");
	await panel.getByRole('button', { name: 'Approve' }).click();
	await expect(page.getByText('Approved. The requester can now run it once.')).toBeVisible();
});

test('project: a decision made in the inspector closes it and says what it did', async ({
	page
}) => {
	const project = await storefront(page);
	await page
		.getByTestId('today-needs')
		.getByRole('link', { name: /SENTRY_DSN/ })
		.click();
	await expect(page).toHaveURL(/open=approval-/);
	const inspector = page.getByRole('complementary').filter({ hasText: 'Send production errors' });
	await inspector.getByRole('button', { name: 'Approve' }).click();
	await expect(page.getByText('Change to SENTRY_DSN approved and applied.')).toBeVisible();
	await expect(page).toHaveURL(new RegExp(`${project}$`));
	await expect(page.getByTestId('today-needs').getByText('SENTRY_DSN')).toHaveCount(0);
});

test('project: "Open app" comes with the first release, not with the address', async ({ page }) => {
	await page.goto('/?mock=installed');
	await expect(page).toHaveURL(/\/w\/site$/);
	await page.goto('/w/site/projects');
	await page.getByRole('link', { name: 'First try', exact: true }).first().click();
	await expect(page).toHaveURL(/\/p\/[^/]+$/);
	const project = new URL(page.url()).pathname;
	const open = page.getByRole('main').getByRole('link', { name: 'Open app' });
	await expect(page.getByTestId('today-status')).toHaveText(/Not deployed/);
	await expect(open).toHaveCount(0);

	// What `oxa deploy` sends: the service, then a deployment of its image.
	const deployment = await page.evaluate(async (projectId) => {
		const send = async (path: string, body: unknown) => {
			const response = await fetch(path, {
				method: 'POST',
				credentials: 'include',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify(body)
			});
			if (!response.ok) throw new Error(`${path}: ${response.status} ${await response.text()}`);
			return (await response.json()) as { id: string };
		};
		await send(`/v1/projects/${projectId}/services`, { name: 'web', kind: 'web' });
		const envs = (await (
			await fetch(`/v1/projects/${projectId}/environments`, { credentials: 'include' })
		).json()) as { data: { id: string }[] };
		const image = `registry.example.com/first-try/web@sha256:${'a'.repeat(64)}`;
		const made = await send(`/v1/environments/${envs.data[0].id}/deployments`, {
			source: { type: 'images', images: { web: image } }
		});
		return made.id;
	}, project.split('/').at(-1)!);
	expect(deployment).toBeTruthy();

	// The service has its address, and nothing answers there yet.
	await page.goto(project);
	await expect(page.getByTestId('today-status')).toBeVisible();
	await page.waitForLoadState('networkidle');
	await expect(page.getByRole('main').getByText('web', { exact: true }).first()).toBeVisible();
	await expect(open).toHaveCount(0);
	// Live: the page offers it.
	await expect(open).toBeVisible({ timeout: 60_000 });
});
