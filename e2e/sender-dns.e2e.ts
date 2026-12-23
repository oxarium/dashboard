import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

type Locale = 'en' | 'id';
type Words = Record<string, string | undefined>;
const words = (locale: Locale): Words =>
	JSON.parse(readFileSync(join(process.cwd(), 'messages', `${locale}.json`), 'utf8')) as Words;

/** Signs in to the demo and opens the workspace's sign-in settings. */
async function openSignIn(page: Page, locale: Locale) {
	await page.addInitScript((lang) => {
		localStorage.setItem('locale', lang);
		sessionStorage.setItem('oxarium-mock-latency', '0');
	}, locale);
	await page.goto('/?mock=demo');
	await expect(page).toHaveURL(/\/w\/acme$/);
	await page.goto('/w/acme/sign-in');
}

/** The rows of the sender's DNS records: SPF, then DMARC. */
const records = (page: Page) => page.getByTestId('sender-dns').locator(':scope > li');

/** Saves the workspace's own sender, so its domain is the one looked up. */
async function useSender(page: Page, w: Words, from: string) {
	const sender = page.getByRole('region', { name: w.wsauth_sender!, exact: true });
	await sender.getByText(w.wsauth_sender_own!, { exact: true }).click();
	await sender.getByLabel(w.wsauth_sender_from!).fill(from);
	await sender.getByLabel(w.wsauth_smtp_host!).fill('smtp.example.com');
	await sender.getByRole('button', { name: w.action_save!, exact: true }).click();
}

for (const locale of ['en', 'id'] as const) {
	const w = words(locale);

	test(`sender DNS (${locale}): each record says what DNS has, with the text to copy`, async ({
		page
	}) => {
		const errors: string[] = [];
		page.on('pageerror', (error) => errors.push(error.message));
		await openSignIn(page, locale);

		// The instance's own sender: both records are there.
		// Its own card: the check is in the card's header, the records in its list.
		const dns = page.getByRole('region', { name: w.sender_dns_title!, exact: true });
		await expect(dns.getByRole('list')).toHaveAccessibleName(
			w.sender_dns_label!.replace('{domain}', 'mail.oxarium.example')
		);
		await expect(records(page)).toHaveCount(2);
		await expect(records(page).nth(0)).toContainText('SPF');
		await expect(records(page).nth(0)).toContainText(w.sender_dns_ok!);
		await expect(records(page).nth(0)).toContainText(
			'v=spf1 include:_spf.mail.oxarium.example ~all'
		);
		await expect(records(page).nth(1)).toContainText('_dmarc.mail.oxarium.example');
		await expect(records(page).nth(1)).toContainText(w.sender_dns_ok!);

		// The workspace's own sender: its domain is looked up; DMARC is missing, by its name.
		await useSender(page, w, 'Acme <login@acme.example.com>');
		await expect(records(page).nth(0)).toContainText('acme.example.com');
		await expect(records(page).nth(1)).toHaveAttribute('data-status', 'missing');
		await expect(records(page).nth(1)).toContainText('_dmarc.acme.example.com');
		await expect(records(page).nth(1)).toContainText(w.sender_dns_missing!);
		// Created at the DNS provider, then checked again.
		await dns.getByRole('button', { name: w.sender_dns_check!, exact: true }).click();
		await expect(records(page).nth(1)).toHaveAttribute('data-status', 'ok');
		await expect(records(page).nth(1)).toContainText('v=DMARC1; p=quarantine');

		// Two SPF records are an error, and what a domain owner wrote is text, never markup.
		await useSender(page, w, 'login@two.example.com');
		await expect(records(page).nth(0)).toHaveAttribute('data-status', 'invalid');
		await expect(records(page).nth(0)).toContainText(w.sender_dns_invalid!);
		await expect(records(page).nth(0)).toContainText(
			'v=spf1 <img src=x onerror="document.title=1"> -all'
		);
		await expect(dns.locator('img')).toHaveCount(0);
		expect(await page.title()).not.toBe('1');

		// A lookup that failed says so, and can be asked again.
		await useSender(page, w, 'login@down.example.com');
		await expect(records(page).nth(0)).toHaveAttribute('data-status', 'unknown');
		await expect(records(page).nth(0)).toContainText(w.sender_dns_unknown!);
		await expect(dns.getByRole('button', { name: w.sender_dns_check!, exact: true })).toBeEnabled();

		// Too many checks: a calm line with the wait, and the records stay as they were.
		await page.evaluate(() => {
			sessionStorage.setItem('oxarium-mock-fail', '429');
			sessionStorage.setItem('oxarium-mock-fail-wait', '6');
		});
		await dns.getByRole('button', { name: w.sender_dns_check!, exact: true }).click();
		const wait = new RegExp(
			w.error_rate_limited_wait!.replace('.', '\\.').replace('{wait}', '6 \\S+')
		);
		await expect(page.locator('[data-sonner-toast]').filter({ hasText: wait })).toBeVisible();
		await expect(records(page).nth(0)).toHaveAttribute('data-status', 'unknown');
		expect(errors).toEqual([]);
	});
}
