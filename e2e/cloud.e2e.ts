import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DEMO_TOTP_SECRET, totp } from './totp';

// The hosted edition (`?mock=cloud`): sign in or up with GitHub, Google or an emailed link, the
// list of workspaces, and a workspace created on a plan and in a currency, a paid one paid first
// by a bank transfer whose proof an operator checks.

type Locale = 'en' | 'id';
type Words = Record<string, string | undefined>;
const words = (locale: Locale): Words =>
	JSON.parse(readFileSync(join(process.cwd(), 'messages', `${locale}.json`), 'utf8')) as Words;

type Currency = 'IDR' | 'USD';
type Plan = { plan: string; prices: Record<Currency, number> };
type Open = { checkout: { amount: number; manual: { transfer_amount: number } } };
type Stored = {
	cloud: {
		links: { token: string; email: string }[];
		unpaid: Record<string, Open>;
		upgrades?: Record<string, Open>;
	};
	workspaces: { id: string; slug: string; currency?: Currency }[];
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
// Each language walks one currency: English pays in US dollars, Indonesian in Rupiah.
const CURRENCY = { en: 'USD', id: 'IDR' } as const;
/** An amount in minor units as its digits on the screen: cents only when there are some. */
const shown = (minor: number, currency: Currency) =>
	currency === 'IDR' || minor % 100 === 0
		? String(currency === 'USD' ? minor / 100 : minor)
		: String(minor);
const pick = (page: Page, currency: Currency) =>
	page.locator(`[data-currency="${currency}"]`).click();
/** What the operator does with a proof: wait (`hold`) or approve at once (`now`). */
const review = (page: Page, how: 'hold' | 'now') =>
	page.evaluate((value) => sessionStorage.setItem('oxarium-mock-review', value), how);
const sendProof = async (page: Page, w: Words) => {
	await page
		.getByLabel(w.pay_proof_file!)
		.setInputFiles({ name: 'bukti.png', mimeType: 'image/png', buffer: Buffer.from('proof') });
	await page.getByRole('button', { name: w.pay_proof_send! }).click();
};

for (const locale of ['en', 'id'] as const) {
	const w = words(locale);
	const currency = CURRENCY[locale];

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
		// The app store stands second among them.
		expect(links[1]?.startsWith(w.nav_apps!)).toBe(true);
		expect(links.filter((_, i) => i !== 1).slice(0, 6)).toEqual(six);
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
		await pick(page, currency);
		await page.getByRole('button', { name: w.workspace_create_submit! }).click();
		await expect(page).toHaveURL(/\/w\/warung-putri$/);
		// A new owner has no two-step verification yet; the mock lets changes through here.
		await review(page, 'hold');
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
		const price = (await plans(page)).find((plan) => plan.plan === 'pro')!.prices[currency];
		expect(digits(await due.textContent())).toContain(shown(price, currency));
		await expect(page.locator('[data-current="true"]')).toHaveAttribute('data-plan', 'free');

		// The way to pay is a transfer: the price plus its unique code, then the proof.
		const db = await stored(page);
		const ws = db.workspaces.find((workspace) => workspace.slug === 'warung-putri')!;
		expect(ws.currency).toBe(currency);
		const asked = db.cloud.upgrades![ws.id].checkout;
		expect(asked.amount).toBe(price);
		expect(digits(await page.getByTestId('pay-transfer').textContent())).toBe(
			shown(asked.manual.transfer_amount, currency)
		);
		await sendProof(page, w);
		await expect(page.getByText(w.pay_awaiting_review!)).toBeVisible();
		await expect(page.getByTestId('pay-proof-sent')).toContainText('bukti.png');
		await expect(page.locator('[data-current="true"]')).toHaveAttribute('data-plan', 'free');

		// The operator approves: the plan switches while the page is open.
		await review(page, 'now');
		await expect(page.locator('[data-current="true"]')).toHaveAttribute('data-plan', 'pro', {
			timeout: 15_000
		});
		await expect(page.getByTestId('platform-paid-until')).toBeVisible();
		await expect(page.getByTestId('platform-due')).toHaveCount(0);
		await expect(page.getByTestId('pay-transfer')).toHaveCount(0);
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
		// Each card says the server's price in the currency chosen; the free plan is chosen.
		for (const paysIn of ['USD', 'IDR', currency] as const) {
			await pick(page, paysIn);
			for (const plan of offered)
				await expect
					.poll(async () =>
						digits(
							await page
								.locator(`[data-plan="${plan.plan}"]`)
								.getByTestId('plan-price')
								.textContent()
						)
					)
					.toBe(shown(plan.prices[paysIn], paysIn));
		}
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
		await pick(page, currency);
		await page.locator('[data-plan="pro"]').click();
		// The button says what comes next.
		await page.getByRole('button', { name: w.workspace_new_continue_payment! }).click();

		await expect(page).toHaveURL(/\/w\/toko-baru$/);
		await review(page, 'hold');
		await expect(page.getByText(w.workspace_waiting_payment!)).toBeVisible();
		// The price in the workspace's currency, and what to transfer: the price plus a unique code.
		await expect(page.getByTestId('pay-amount')).toBeVisible();
		// The plan being paid for, not the Free one still in force.
		await expect(page.getByTestId('pay-plan')).toContainText('Pro');
		expect(digits(await page.getByTestId('pay-plan').textContent())).toContain(
			shown(pro.prices[currency], currency)
		);
		expect(digits(await page.getByTestId('pay-amount').textContent())).toBe(
			shown(pro.prices[currency], currency)
		);
		const db = await stored(page);
		const ws = db.workspaces.find((workspace) => workspace.slug === 'toko-baru')!;
		expect(ws.currency).toBe(currency);
		const { manual } = db.cloud.unpaid[ws.id].checkout;
		expect(manual.transfer_amount).toBeGreaterThan(pro.prices[currency]);
		expect(digits(await page.getByTestId('pay-transfer').textContent())).toBe(
			shown(manual.transfer_amount, currency)
		);
		await expect(page.getByTestId('pay-account')).toBeVisible();
		// Not paid yet: it waits in the list too.
		await page.goto('/workspaces');
		await expect(
			page.getByTestId('workspace-card').filter({ hasText: 'Toko Baru' })
		).toHaveAttribute('data-status', 'pending_payment');

		await page.goto('/w/toko-baru');
		// A proof must be a picture or a PDF.
		await page
			.getByLabel(w.pay_proof_file!)
			.setInputFiles({ name: 'catatan.txt', mimeType: 'text/plain', buffer: Buffer.from('x') });
		await page.getByRole('button', { name: w.pay_proof_send! }).click();
		await expect(page.getByText(w.pay_proof_type!)).toBeVisible();
		await sendProof(page, w);
		// Sent: it waits for the operator, and the workspace stays closed.
		await expect(page.getByText(w.pay_awaiting_review!)).toBeVisible();
		await expect(page.getByTestId('pay-proof-sent')).toContainText('bukti.png');
		await expect(page.getByText(w.workspace_waiting_payment!)).toBeVisible();

		// Approved: the page turns into the workspace, which is now open.
		await review(page, 'now');
		await expect(page.getByText(w.workspace_waiting_payment!)).toHaveCount(0, { timeout: 15_000 });
		await expect(page).toHaveURL(/\/w\/toko-baru$/);
		await expect(page.getByRole('navigation', { name: w.nav_workspace_label! })).toBeVisible();

		// Its invoice is in the currency it was paid in.
		await page.goto('/w/toko-baru/plan');
		const total = page.getByTestId('invoice-total').first();
		await expect(total).toBeVisible();
		expect(digits(await total.textContent())).toBe(shown(pro.prices[currency], currency));
		await expect(total).toContainText(currency === 'USD' ? '$' : 'Rp');

		// Suspended (a renewal not paid): the overview says so and nothing new is made.
		await page.evaluate(() => {
			const db = JSON.parse(sessionStorage.getItem('oxarium-mock-db')!) as {
				workspaces: { slug: string; status?: string }[];
			};
			db.workspaces.find((one) => one.slug === 'toko-baru')!.status = 'suspended';
			sessionStorage.setItem('oxarium-mock-db', JSON.stringify(db));
		});
		await page.goto('/w/toko-baru');
		await expect(page.getByTestId('workspace-suspended')).toContainText(
			w.workspace_suspended_notice!
		);
		await expect(page.getByRole('button', { name: w.projects_create! })).toBeDisabled();
		await page.getByTestId('workspace-suspended').getByRole('link').click();
		await expect(page).toHaveURL(/\/w\/toko-baru\/plan$/);
	});

	test(`cloud (${locale}): a service runs on a size of the plan; a larger one is paid first`, async ({
		page
	}) => {
		await open(page, locale);
		await github(page, w);
		await review(page, 'hold');
		await page.goto('/w/acme/projects');
		await page.getByRole('link', { name: 'Storefront', exact: true }).first().click();
		await expect(page).toHaveURL(/\/p\/[^/]+$/);
		const compute = `${new URL(page.url()).pathname}/env/production/compute/services`;
		const dialog = page.getByRole('dialog');
		const size = (name: string) => dialog.locator(`[data-size="${name}"]`);
		const scale = async () => {
			await page.goto(compute);
			await page.getByRole('button', { name: /: api$/ }).click();
			await page.getByRole('menuitem', { name: w.compute_scale! }).click();
			await expect(dialog).toBeVisible();
		};

		// No numbers of its own: the plan's sizes, each included or with its price a month.
		await scale();
		await expect(dialog.getByText(w.compute_memory!, { exact: true })).toHaveCount(0);
		await expect(size('nano').getByRole('radio')).toBeChecked();
		await expect(size('micro')).toContainText(w.compute_size_included!);
		expect(digits(await size('small').textContent())).toContain('50000');
		await size('small').click();
		await dialog.getByRole('button', { name: w.action_save! }).click();
		await expect(dialog).toHaveCount(0);

		// It waits for its payment: the row says so and leads to where it is paid.
		await page.getByRole('link', { name: w.compute_size_pay!, exact: true }).click();
		await expect(page).toHaveURL(/\/w\/acme\/plan$/);
		const due = page.getByTestId('platform-due');
		await expect(due).toHaveAttribute('data-purpose', 'add_on');
		expect(digits(await due.textContent())).toContain('50000');
		await sendProof(page, w);
		await review(page, 'now');
		await expect(due).toHaveCount(0, { timeout: 15_000 });

		// Paid: the service runs on the larger size.
		await scale();
		await expect(size('small').getByRole('radio')).toBeChecked();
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
