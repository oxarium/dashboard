import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DEMO_TOTP_SECRET, totp } from './totp';

// The hosted edition (`?mock=cloud`): sign in or up with GitHub, Google or an emailed link, the
// list of workspaces, and a workspace created on a plan, a paid one paid first.

type Locale = 'en' | 'id';
type Words = Record<string, string | undefined>;
const words = (locale: Locale): Words =>
	JSON.parse(readFileSync(join(process.cwd(), 'messages', `${locale}.json`), 'utf8')) as Words;

type Plan = { plan: string; price_idr: number };
type Stored = {
	cloud: { links: { token: string; email: string }[] };
	accounts: { email: string }[];
};

async function open(page: Page, locale: Locale) {
	await page.addInitScript((lang) => {
		localStorage.setItem('locale', lang);
		sessionStorage.setItem('oxarium-mock-latency', '0');
	}, locale);
	await page.goto('/?mock=cloud');
	await expect(page).toHaveURL(/\/login$/);
}

/** The demo owner comes back from GitHub: an owner has two-step verification, so a code follows. */
async function github(page: Page, w: Words) {
	await page.getByRole('link', { name: w.login_continue_github! }).click();
	await expect(page).toHaveURL(/\/login\/mfa/);
	// The ticket does not stay in the address bar.
	await expect(page).not.toHaveURL(/mfa_ticket/);
	// Six digits send themselves.
	await page.getByLabel(w.login_totp_label!).fill(totp(DEMO_TOTP_SECRET).code);
	await expect(page).toHaveURL(/\/workspaces$/);
}

const stored = (page: Page) =>
	page.evaluate(() => JSON.parse(sessionStorage.getItem('oxarium-mock-db')!) as Stored);
const plans = (page: Page) =>
	page.evaluate(async () => ((await (await fetch('/v1/plans')).json()) as { data: Plan[] }).data);
const sizes = (page: Page) =>
	page.evaluate(
		async () =>
			(
				(await (await fetch('/v1/compute/sizes')).json()) as {
					data: { name: string; label: string }[];
				}
			).data
	);
const digits = (text: string | null) => (text ?? '').replace(/\D/g, '');

for (const locale of ['en', 'id'] as const) {
	const w = words(locale);

	test(`cloud (${locale}): one screen to sign in, and no password on it`, async ({ page }) => {
		await open(page, locale);
		await expect(page.getByRole('link', { name: w.login_continue_github! })).toBeVisible();
		await expect(page.getByRole('link', { name: w.login_continue_google! })).toBeVisible();
		await expect(page.getByRole('button', { name: w.login_link_send! })).toBeVisible();
		await expect(page.locator('input[type="password"]')).toHaveCount(0);

		// An account that has a password finds its form one press away, and the way back.
		await page.getByRole('button', { name: w.login_with_password! }).click();
		await expect(page.locator('input[type="password"]')).toBeVisible();
		await page.getByRole('button', { name: w.login_other_ways! }).click();
		await expect(page.getByRole('link', { name: w.login_continue_github! })).toBeVisible();
	});

	test(`cloud (${locale}): GitHub signs in to the list of workspaces`, async ({ page }) => {
		await open(page, locale);
		await github(page, w);
		await expect(page).toHaveURL(/\/workspaces$/);
		const cards = page.getByTestId('workspace-card');
		await expect(cards).toHaveCount(2);

		const acme = cards.filter({ hasText: 'Acme' });
		await expect(acme).toHaveAttribute('data-status', 'active');
		await expect(acme.getByTestId('plan-pill')).toHaveText(w.platform_plan_pro!);
		// A workspace not paid yet says so and offers to pay.
		const waiting = cards.filter({ hasText: 'Kopi Senja' });
		await expect(waiting).toHaveAttribute('data-status', 'pending_payment');
		await expect(waiting).toContainText(w.workspace_waiting_payment!);
		await expect(waiting.getByRole('link', { name: w.workspace_pay!, exact: true })).toBeVisible();

		await acme.getByRole('link', { name: 'Acme' }).click();
		await expect(page).toHaveURL(/\/w\/acme$/);
		// Its home says the plan and this month's use of it.
		await expect(page.getByTestId('plan-usage').locator('li').first()).toBeVisible();
		await expect(page.locator('main').getByTestId('plan-pill')).toHaveText(w.platform_plan_pro!);
	});

	test(`cloud (${locale}): the workspace's sidebar is the owner's six, then the groups`, async ({
		page
	}) => {
		await open(page, locale);
		await github(page, w);
		await page.goto('/w/acme');
		const rail = page.getByRole('navigation', { name: w.nav_workspace_label! });
		const six = [
			w.nav_projects!,
			w.nav_team!,
			w.nav_integrations!,
			w.nav_usage!,
			w.nav_workspace_billing!,
			w.nav_settings!
		];
		await expect(rail.getByRole('link').first()).toBeVisible();
		const links = (await rail.getByRole('link').allTextContents()).map((text) => text.trim());
		expect(links.slice(0, 6)).toEqual(six);
		// Users never see servers.
		await expect(rail.getByRole('link', { name: w.nav_servers!, exact: true })).toHaveCount(0);

		// API tokens are a section of Settings.
		await rail.getByRole('link', { name: w.nav_settings!, exact: true }).click();
		const sections = page.getByRole('navigation', { name: w.nav_settings!, exact: true });
		await sections.getByRole('link', { name: w.nav_tokens!, exact: true }).click();
		await expect(page).toHaveURL(/\/w\/acme\/tokens$/);
		await expect(rail.getByRole('link', { name: w.nav_settings!, exact: true })).toHaveAttribute(
			'aria-current',
			'page'
		);

		await rail.getByRole('link', { name: w.nav_integrations!, exact: true }).click();
		await expect(page.getByRole('heading', { name: 'GitHub' })).toBeVisible();
		// Usage and Billing are two pages.
		await rail.getByRole('link', { name: w.nav_usage!, exact: true }).click();
		await expect(page.getByTestId('platform-meters')).toBeVisible();
		await rail.getByRole('link', { name: w.nav_workspace_billing!, exact: true }).click();
		await expect(page.locator('[data-current="true"]')).toHaveAttribute('data-plan', 'pro');
	});

	test(`cloud (${locale}): billing offers Free and Pro, and an upgrade is paid first`, async ({
		page
	}) => {
		await open(page, locale);
		await page.getByRole('link', { name: w.login_continue_google! }).click();
		await page.getByLabel(w.field_name!).fill('Warung Putri');
		await page.getByRole('button', { name: w.workspace_create_submit! }).click();
		await expect(page).toHaveURL(/\/w\/warung-putri$/);
		// A new owner has no two-step verification yet; the mock lets changes through here.
		await page.evaluate(() => sessionStorage.setItem('oxarium-mock-require-mfa', '0'));
		// The first entry passes by the security page, once.
		await page.goto('/w/warung-putri/plan');
		await expect(page).toHaveURL(/\/account\/security/);
		await page.goto('/w/warung-putri/plan');
		await expect(page).toHaveURL(/\/w\/warung-putri\/plan$/);

		const choices = page.locator('[data-testid="platform-choices"] > li');
		await expect(choices).toHaveCount(2);
		await expect(page.locator('[data-current="true"]')).toHaveAttribute('data-plan', 'free');
		const pro = page.locator('[data-plan="pro"]');
		for (const fact of ['compute', 'pitr', 'backups'])
			await expect(pro.locator(`[data-fact="${fact}"]`)).toBeVisible();

		await pro.getByRole('button').click();
		await page
			.getByRole('alertdialog')
			.getByRole('button', { name: w.platform_confirm!.replace('{plan}', w.platform_plan_pro!) })
			.click();
		// Still on Free until the payment is in; what is due says so, with the way to pay.
		const due = page.getByTestId('platform-due');
		await expect(due).toHaveAttribute('data-purpose', 'upgrade');
		const price = (await plans(page)).find((plan) => plan.plan === 'pro')!.price_idr;
		expect(digits(await due.textContent())).toContain(String(price));
		await expect(page.locator('[data-current="true"]')).toHaveAttribute('data-plan', 'free');

		await due.getByRole('link', { name: w.workspace_pay_now! }).click();
		await expect(page).toHaveURL(/\/w\/warung-putri\/plan$/);
		await expect(page.locator('[data-current="true"]')).toHaveAttribute('data-plan', 'pro');
		await expect(page.getByTestId('platform-paid-until')).toBeVisible();
		await expect(page.getByTestId('platform-due')).toHaveCount(0);
	});

	test(`cloud (${locale}): a refused GitHub sign-in says why`, async ({ page }) => {
		await open(page, locale);
		await page.evaluate(() => sessionStorage.setItem('oxarium-mock-oauth', 'oauth_denied'));
		await page.getByRole('link', { name: w.login_continue_github! }).click();
		await expect(page.getByRole('alert')).toHaveText(w.login_error_oauth_denied!);
		await expect(page.getByRole('link', { name: w.login_continue_github! })).toBeVisible();
	});

	test(`cloud (${locale}): a new account makes its first workspace on Free`, async ({ page }) => {
		await open(page, locale);
		await page.getByRole('link', { name: w.login_continue_google! }).click();
		// Nothing to list yet: straight to making one.
		await expect(page).toHaveURL(/\/workspaces\/new$/);
		const offered = await plans(page);
		for (const plan of offered)
			await expect(page.locator(`[data-plan="${plan.plan}"]`)).toBeVisible();
		// Each card says the server's price; the free plan is chosen.
		for (const plan of offered)
			expect(
				digits(
					await page.locator(`[data-plan="${plan.plan}"]`).getByTestId('plan-price').textContent()
				)
			).toBe(String(plan.price_idr));
		// And what it comes with: the size by the server's label, restore and backups.
		const nano = (await sizes(page)).find((size) => size.name === 'nano')!;
		const free = page.locator('[data-plan="free"]');
		await expect(free.locator('[data-fact="compute"]')).toContainText(
			nano.label.replace(/ RAM$/, '')
		);
		for (const fact of ['pitr', 'backups'])
			for (const plan of offered)
				await expect(
					page.locator(`[data-plan="${plan.plan}"] [data-fact="${fact}"]`)
				).toBeVisible();
		await expect(page.locator('[data-plan="free"] input')).toBeChecked();

		await page.getByLabel(w.field_name!).fill('Warung Putri');
		await page.getByRole('button', { name: w.workspace_create_submit! }).click();
		await expect(page).toHaveURL(/\/w\/warung-putri$/);
		await expect(page.getByRole('heading', { name: 'Warung Putri', level: 1 })).toBeVisible();
		await expect(page.getByText(w.workspace_waiting_payment!)).toHaveCount(0);
	});

	test(`cloud (${locale}): a paid plan is paid first, then the workspace opens`, async ({
		page
	}) => {
		await open(page, locale);
		await github(page, w);
		await page.getByRole('link', { name: w.workspaces_new! }).click();
		const pro = (await plans(page)).find((plan) => plan.plan === 'pro')!;
		await page.getByLabel(w.field_name!).fill('Toko Baru');
		await page.locator('[data-plan="pro"]').click();
		// The button says what comes next.
		await page.getByRole('button', { name: w.workspace_new_continue_payment! }).click();

		await expect(page).toHaveURL(/\/w\/toko-baru$/);
		await expect(page.getByText(w.workspace_waiting_payment!)).toBeVisible();
		expect(digits(await page.getByTestId('pay-amount').textContent())).toBe(String(pro.price_idr));
		// Not paid yet: it waits in the list too.
		await page.goto('/workspaces');
		await expect(
			page.getByTestId('workspace-card').filter({ hasText: 'Toko Baru' })
		).toHaveAttribute('data-status', 'pending_payment');

		await page.goto('/w/toko-baru');
		await page.getByRole('link', { name: w.workspace_pay_now! }).click();
		// The checkout returns to the workspace, which is now open.
		await expect(page).toHaveURL(/\/w\/toko-baru$/);
		await expect(page.getByText(w.workspace_waiting_payment!)).toHaveCount(0);
		await expect(page.getByRole('navigation', { name: w.nav_workspace_label! })).toBeVisible();
	});

	test(`cloud (${locale}): an emailed link signs in once`, async ({ page }) => {
		await open(page, locale);
		await page.getByLabel(w.field_email!).fill('sari@example.com');
		await page.getByRole('button', { name: w.login_link_send! }).click();
		await expect(page.getByRole('status').filter({ hasText: 'sari@example.com' })).toBeVisible();

		const link = (await stored(page)).cloud.links.at(-1)!;
		expect(link.email).toBe('sari@example.com');
		await page.goto(`/login/email#token=${link.token}`);
		await expect(page).toHaveURL(/\/workspaces$/);
		// The token left the address bar, and the link does not work twice.
		expect(page.url()).not.toContain(link.token);
		await page.context().clearCookies();
		await page.evaluate(() => {
			const db = JSON.parse(sessionStorage.getItem('oxarium-mock-db')!) as {
				current_session: string | null;
			};
			db.current_session = null;
			sessionStorage.setItem('oxarium-mock-db', JSON.stringify(db));
		});
		await page.goto(`/login/email#token=${link.token}`);
		await expect(page.getByRole('alert')).toHaveText(w.login_error_link_expired!);
	});
}
