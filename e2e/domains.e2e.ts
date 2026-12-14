import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

type Locale = 'en' | 'id';
type Words = Record<string, string | undefined>;
const words = (locale: Locale): Words =>
	JSON.parse(readFileSync(join(process.cwd(), 'messages', `${locale}.json`), 'utf8')) as Words;

/** The rows of the domains list (direct children: a row can hold the list of its records). */
const rows = (page: Page, w: Words) =>
	page.getByRole('list', { name: w.compute_tab_domains!, exact: true }).locator('> li');

/** Signs in to the demo and opens the domains of Checkout's production. */
async function openDomains(page: Page, locale: Locale, w: Words) {
	await page.addInitScript((lang) => {
		localStorage.setItem('locale', lang);
		sessionStorage.setItem('oxarium-mock-latency', '0');
	}, locale);
	await page.goto('/?mock=demo');
	await expect(page).toHaveURL(/\/w\/acme$/);
	await page.goto('/w/acme/projects');
	await page.getByRole('link', { name: 'Checkout', exact: true }).first().click();
	await page.waitForURL(/\/p\/[^/]+$/);
	await page.goto(`${new URL(page.url()).pathname}/env/production/compute/domains`);
	await expect(rows(page, w).first()).toBeVisible();
}

async function add(page: Page, w: Words, hostname: string) {
	await page.getByRole('button', { name: w.compute_domain_add!, exact: true }).click();
	const dialog = page.getByRole('dialog');
	await dialog.getByLabel(w.compute_domain_hostname!).fill(hostname);
	await dialog.getByRole('button', { name: w.compute_domain_add!, exact: true }).click();
	await expect(dialog).toBeHidden();
	return rows(page, w).filter({ hasText: hostname });
}

/** Moves the last check of a domain into the past, as if that long had gone by. */
const lastCheckedAgo = (page: Page, hostname: string, minutes: number) =>
	page.evaluate(
		([name, ago]) => {
			type Stored = {
				compute?: Record<string, { domains: { hostname: string; checked_at: string }[] }>;
			};
			const db = JSON.parse(sessionStorage.getItem('oxarium-mock-db')!) as Stored;
			for (const project of Object.values(db.compute ?? {}))
				for (const domain of project.domains)
					if (domain.hostname === name)
						domain.checked_at = new Date(Date.now() - Number(ago) * 60_000).toISOString();
			sessionStorage.setItem('oxarium-mock-db', JSON.stringify(db));
		},
		[hostname, minutes] as const
	);

for (const locale of ['en', 'id'] as const) {
	const w = words(locale);

	test(`domains (${locale}): a certificate is issued, and says until when it holds`, async ({
		page
	}) => {
		await openDomains(page, locale, w);
		// A generated address: its certificate is the platform's to keep, so no date.
		await expect(rows(page, w).first()).toContainText(w.compute_domain_default!);
		await expect(page.getByTestId('certificate')).toHaveCount(0);
		const until = new RegExp(`^${w.compute_domain_certificate!.replace('{date}', '\\S.*\\d{4}')}$`);

		// A new one: the records to create while the DNS is what is missing.
		const row = await add(page, w, 'shop.example.com');
		await expect(row).toContainText(w.compute_domain_status_pending_verification!);
		await expect(row.getByRole('list')).toBeVisible();
		await row.getByRole('button', { name: w.compute_domain_check!, exact: true }).click();
		await row.getByRole('button', { name: w.compute_domain_check!, exact: true }).click();
		// Issuing: the DNS is done, so its records and their button are gone.
		await expect(row).toContainText(w.compute_domain_status_issuing!);
		await expect(row.getByRole('list')).toHaveCount(0);
		await expect(
			row.getByRole('button', { name: w.compute_domain_check!, exact: true })
		).toHaveCount(0);
		// Issued, by itself.
		await expect(row).toContainText(w.compute_domain_status_active!, { timeout: 30_000 });
		await expect(row.getByTestId('certificate')).toHaveText(until);
	});

	test(`domains (${locale}): a refused certificate says why, and when to try again`, async ({
		page
	}) => {
		// Two refusals and a second try, each a few seconds of the mock's certificate authority.
		test.setTimeout(90_000);
		await openDomains(page, locale, w);
		for (const [hostname, reason] of [
			['caa.example.com', w.compute_domain_problem_caa_forbids!],
			['refused.example.com', w.compute_domain_problem_acme_failed!]
		] as const) {
			const row = await add(page, w, hostname);
			await row.getByRole('button', { name: w.compute_domain_check!, exact: true }).click();
			await row.getByRole('button', { name: w.compute_domain_check!, exact: true }).click();
			await expect(row).toContainText(w.compute_domain_status_failed!, { timeout: 30_000 });
			// One line: the reason, and the time it can be tried again. Nothing to press before.
			const line = row.locator('p');
			await expect(line).toHaveText(
				new RegExp(
					`^\\s*${reason.replace(/[.]/g, '\\.')}\\s+${w
						.compute_domain_retry_at!.replace('.', '\\.')
						.replace('{time}', '\\d{2}[:.]\\d{2}')}\\s*$`
				)
			);
			await expect(row.getByRole('button', { name: w.action_retry!, exact: true })).toHaveCount(0);
			await expect(row.getByRole('list')).toHaveCount(0);
			await expect(row.locator('p')).not.toHaveClass(/text-danger/);
		}

		// An hour later it can be tried again, and the certificate authority is asked again.
		await lastCheckedAgo(page, 'caa.example.com', 61);
		await page.reload();
		const row = rows(page, w).filter({ hasText: 'caa.example.com' });
		await expect(row.locator('p')).toHaveText(
			new RegExp(`^\\s*${w.compute_domain_problem_caa_forbids!.replace(/[.]/g, '\\.')}\\s*`)
		);
		await row.getByRole('button', { name: w.action_retry!, exact: true }).click();
		await expect(row).toContainText(w.compute_domain_status_issuing!);
		await expect(row.locator('p')).toHaveCount(0);
		await expect(row).toContainText(w.compute_domain_status_failed!, { timeout: 30_000 });
	});
}
